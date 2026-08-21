/**
 * The durable character library: character cards, lorebooks, and character
 * memories in one `roleplay` storage domain, exposed in-process as
 * `ctx.characterLibrary` and to a browser through the same methods' `@Remote`
 * declarations. Authoring is a human action — no model-facing tool writes
 * here, and a memory reaches this store only after a person accepted it in
 * the extraction gate.
 * @module @deepseek-ai/dsh-roleplay-character
 */

import { Context, Service } from '@deepseek-ai/cordis'
import type { KvTable } from '@deepseek-ai/dsh-storage-domain'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { characterCardSchema, characterMemorySchema, lorebookSchema, roleplayDomainSpec } from './spec.ts'
import type {
  CharacterCard,
  CharacterCardInput,
  CharacterMemory,
  CharacterMemoryInput,
  EditableCardField,
  Lorebook,
} from './types.ts'
import type { CharacterId, LorebookId, MemoryId } from './brand.ts'

export type * from './types.ts'
export { CharacterId, LorebookEntryId, LorebookId, MemoryId } from './brand.ts'
export { expandCardMacros } from './macros.ts'
export { renderCardContext, renderCardPrompt } from './render.ts'
export {
  characterCardSchema,
  characterMemorySchema,
  editableCardFieldSchema,
  extensionFieldsSchema,
  lorebookEntrySchema,
  lorebookSchema,
  roleplayDomainSpec,
} from './spec.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    characterLibrary: CharacterLibraryStore
  }
}

/**
 * Validate one record against the durable schema before it reaches storage,
 * so an in-process caller and a browser caller are rejected by the same rule
 * with the same message rather than only at the storage boundary.
 * @param schema - the record's durable schema.
 * @param record - the candidate record.
 * @param label - the record kind, used in the failure message.
 * @returns the parsed record.
 */
function validated<T>(
  schema: { safeParse: (value: unknown) => { success: boolean; data?: T; error?: unknown } },
  record: unknown,
  label: string,
): T {
  const result = schema.safeParse(record)
  if (!result.success || result.data === undefined) {
    throw new TypeError(`invalid ${label}: ${JSON.stringify(result.error)}`)
  }
  return result.data
}

/**
 * Storage-domain library of character cards, lorebooks, and character
 * memories. It owns the three record sets and offers only CRUD over them;
 * every roleplay behaviour built on a card lives in a consumer package.
 */
export class CharacterLibraryStore extends TypertRemoteService {
  static inject = ['storageDomain']

  private characters?: KvTable<CharacterId, CharacterCard>
  private lorebooks?: KvTable<LorebookId, Lorebook>
  private memories?: KvTable<MemoryId, CharacterMemory>

  /**
   * @param ctx - Host context carrying the storage-domain form.
   */
  constructor(ctx: Context) {
    super(ctx, 'characterLibrary')
  }

  /** Open and own the one roleplay library domain. */
  protected async [Service.init](): Promise<void> {
    const domain = await this.ctx.storageDomain.open(roleplayDomainSpec)
    this.ctx.effect(() => () => domain.close(), 'roleplay-character.domainClose')
    this.characters = domain.table('characters')
    this.lorebooks = domain.table('lorebooks')
    this.memories = domain.table('memories')
  }

  /**
   * Every stored character card, ordered by name then id so a library listing
   * is stable across processes.
   * @returns the whole card set.
   */
  @Remote('listCharacters')
  listCharacters(): Promise<CharacterCard[]> {
    return Promise.resolve([...this.requireCharacters().entries()]
      .map(([, card]) => card)
      .sort(byNameThenId))
  }

  /**
   * Read one character card.
   * @param id - the card's identity.
   * @returns the card, or `null` when no card carries that id.
   */
  @Remote('getCharacter')
  getCharacter(id: CharacterId): Promise<CharacterCard | null> {
    return Promise.resolve(this.peekCharacter(id))
  }

  /**
   * Read one character card without yielding. The durable table is already
   * resident once the domain is open, so this is the same read {@link
   * CharacterLibraryStore.getCharacter} performs.
   *
   * It exists because `agent/created` is an unawaited emit: a listener that
   * awaits a promise installs its contribution AFTER the driver may already
   * have assembled the first prompt. A consumer that must be in place before
   * the first request reads through here instead.
   * @param id - the card's identity.
   * @returns the card, or `null` when no card carries that id.
   */
  peekCharacter(id: CharacterId): CharacterCard | null {
    return this.requireCharacters().get(id) ?? null
  }

  /**
   * Create or replace one character card. `createdAt` is preserved from any
   * existing record and `updatedAt` is stamped here, so a caller can neither
   * backdate a card nor claim an edit it did not make.
   * @param input - the whole card as the author supplies it, without timestamps.
   * @returns the stored card, including both timestamps.
   */
  @Remote('putCharacter')
  async putCharacter(input: CharacterCardInput): Promise<CharacterCard> {
    const table = this.requireCharacters()
    const now = Date.now()
    const createdAt = table.get(input.id)?.createdAt ?? now
    const card = validated<CharacterCard>(characterCardSchema, {
      ...input,
      createdAt,
      // A host clock that moved backwards must not produce a record the
      // durable schema then refuses to read.
      updatedAt: Math.max(now, createdAt),
    }, 'character card')
    await table.put(card.id, card)
    return card
  }

  /**
   * Overlay whitelisted fields on one stored card atomically, and report what
   * the write superseded.
   *
   * In-process only, with no `@Remote` twin: it exists so the memory-extraction
   * apply path can write a card edit without widening what a browser may set.
   *
   * It routes through `KvTable.update` rather than
   * {@link CharacterLibraryStore.putCharacter}, whose read-then-write cannot
   * be atomic. `update` runs its function against the value current at its own
   * slot on the domain's write chain, which fixes three things together: two
   * concurrent edits to one popular card no longer lose one; the returned
   * `superseded` value is the one this write actually replaced, so an audit
   * record built from it cannot name text that was already stale; and a write
   * racing a {@link CharacterLibraryStore.deleteCharacter} fails with
   * `missing-key` instead of resurrecting the card under a fresh timestamp.
   * @param id - the card's identity.
   * @param fields - the whitelisted fields to write; an absent field is untouched.
   * @returns the stored card, the value this write superseded, and which of the
   * supplied fields actually differed from it.
   * @throws DomainError `missing-key` when no card carries that id.
   */
  async updateCharacterFields(
    id: CharacterId,
    fields: Readonly<Partial<Record<EditableCardField, string>>>,
  ): Promise<CharacterFieldUpdate> {
    let outcome: { superseded: CharacterCard; changed: EditableCardField[] } | undefined
    const card = await this.requireCharacters().update(id, (current) => {
      const changed = (Object.entries(fields) as [EditableCardField, string | undefined][])
        .filter(([field, value]) => value !== undefined && current[field] !== value)
        .map(([field]) => field)
      outcome = { superseded: current, changed }
      if (changed.length === 0) return current
      const now = Date.now()
      return validated<CharacterCard>(characterCardSchema, {
        ...current,
        ...Object.fromEntries(changed.map(field => [field, fields[field]])),
        updatedAt: Math.max(now, current.createdAt),
      }, 'character card')
    })
    // `update` runs its function exactly once before it resolves, and rejects
    // without running it at all, so a resolved call always leaves this set.
    // oxlint-disable-next-line typescript/no-non-null-assertion
    return { card, ...outcome! }
  }

  /**
   * Delete one character card and the memories it owns. A session that already
   * selected the card keeps its logged selection; this removes only the
   * library records.
   *
   * The card is removed FIRST and the memories after. Each delete is its own
   * job on the domain's write chain and nothing locks the span from reading
   * the memory set to finishing the loop, so a concurrent `putMemory` can
   * escape the sweep and a mid-cascade failure can leave part of it standing.
   * Removing the card first makes both harmless: every surviving memory names
   * a card nothing resolves, so injection skips it and no listing reaches it.
   * The reverse order fails worse — a still-selectable character that has
   * silently lost half its history is a state no surface can explain.
   *
   * Memory deletion is therefore best-effort and NOT transactional: a stray
   * memory naming a deleted card is unreachable rather than incorrect, and a
   * re-run of this call finishes the sweep.
   * @param id - the card's identity.
   * @returns `true` when a card record existed, `false` when it was already absent.
   */
  @Remote('deleteCharacter')
  async deleteCharacter(id: CharacterId): Promise<boolean> {
    const existed = await this.requireCharacters().delete(id)
    const memories = this.requireMemories()
    for (const [key, memory] of memories.entries()) {
      if (memory.characterId === id) await memories.delete(key)
    }
    return existed
  }

  /**
   * Every memory one character owns, in a stable order across processes.
   * @param characterId - the owning card's identity.
   * @returns the character's memories, oldest first.
   */
  @Remote('listMemories')
  listMemories(characterId: CharacterId): Promise<CharacterMemory[]> {
    return Promise.resolve(this.peekMemories(characterId))
  }

  /**
   * Every memory one character owns, without yielding, for the same reason
   * {@link CharacterLibraryStore.peekCharacter} exists: the injection path
   * reads it inside a synchronous append that must finish every throwing
   * expression before its first `session.append`.
   *
   * The order is `createdAt` ascending, then `id` lexicographically. A
   * {@link MemoryId} carries no time component, so two memories stamped in the
   * same millisecond order deterministically but NOT chronologically — the
   * tiebreak is stable across processes and across replays, which is what a
   * pinned block needs, and it is not a claim about which was written first.
   * @param characterId - the owning card's identity.
   * @returns the character's memories, oldest first.
   */
  peekMemories(characterId: CharacterId): CharacterMemory[] {
    return [...this.requireMemories().entries()]
      .map(([, memory]) => memory)
      .filter(memory => memory.characterId === characterId)
      .sort(byCreatedAtThenId)
  }

  /**
   * Create or replace one memory. `createdAt` is preserved from any existing
   * record and stamped here otherwise, so a caller can neither backdate a
   * memory nor claim one it did not write.
   * @param input - the whole memory as the apply path supplies it, without `createdAt`.
   * @returns the stored memory, including its stamp.
   */
  @Remote('putMemory')
  async putMemory(input: CharacterMemoryInput): Promise<CharacterMemory> {
    const table = this.requireMemories()
    const createdAt = table.get(input.id)?.createdAt ?? Date.now()
    const memory = validated<CharacterMemory>(
      characterMemorySchema,
      { ...input, createdAt },
      'character memory',
    )
    await table.put(memory.id, memory)
    return memory
  }

  /**
   * Delete one memory permanently. There is no soft-delete and no restore.
   * @param id - the memory's identity.
   * @returns `true` when a record existed, `false` when it was already absent.
   */
  @Remote('deleteMemory')
  deleteMemory(id: MemoryId): Promise<boolean> {
    return this.requireMemories().delete(id)
  }

  /**
   * Every stored lorebook, ordered by name then id.
   * @returns the whole lorebook set.
   */
  @Remote('listLorebooks')
  listLorebooks(): Promise<Lorebook[]> {
    return Promise.resolve([...this.requireLorebooks().entries()]
      .map(([, lorebook]) => lorebook)
      .sort(byNameThenId))
  }

  /**
   * Read one lorebook.
   * @param id - the lorebook's identity.
   * @returns the lorebook, or `null` when no lorebook carries that id.
   */
  @Remote('getLorebook')
  getLorebook(id: LorebookId): Promise<Lorebook | null> {
    return Promise.resolve(this.peekLorebook(id))
  }

  /**
   * Read one lorebook without yielding, for the same reason {@link
   * CharacterLibraryStore.peekCharacter} exists.
   * @param id - the lorebook's identity.
   * @returns the lorebook, or `null` when no lorebook carries that id.
   */
  peekLorebook(id: LorebookId): Lorebook | null {
    return this.requireLorebooks().get(id) ?? null
  }

  /**
   * Create or replace one lorebook, entries included.
   * @param lorebook - the whole lorebook record.
   * @returns the stored lorebook.
   */
  @Remote('putLorebook')
  async putLorebook(lorebook: Lorebook): Promise<Lorebook> {
    const stored = validated<Lorebook>(lorebookSchema, lorebook, 'lorebook')
    await this.requireLorebooks().put(stored.id, stored)
    return stored
  }

  /**
   * Delete one lorebook.
   * @param id - the lorebook's identity.
   * @returns `true` when a record existed, `false` when it was already absent.
   */
  @Remote('deleteLorebook')
  deleteLorebook(id: LorebookId): Promise<boolean> {
    return this.requireLorebooks().delete(id)
  }

  /** The character table, once the domain is open. */
  private requireCharacters(): KvTable<CharacterId, CharacterCard> {
    if (this.characters === undefined) {
      throw new Error('roleplay character library used before its domain was opened')
    }
    return this.characters
  }

  /** The lorebook table, once the domain is open. */
  private requireLorebooks(): KvTable<LorebookId, Lorebook> {
    if (this.lorebooks === undefined) {
      throw new Error('roleplay character library used before its domain was opened')
    }
    return this.lorebooks
  }

  /** The memory table, once the domain is open. */
  private requireMemories(): KvTable<MemoryId, CharacterMemory> {
    if (this.memories === undefined) {
      throw new Error('roleplay character library used before its domain was opened')
    }
    return this.memories
  }
}

/** What one {@link CharacterLibraryStore.updateCharacterFields} write did. */
export interface CharacterFieldUpdate {
  /** The stored card after the overlay. */
  card: CharacterCard
  /** The value this write superseded; the only trustworthy source of an audit record's prior text. */
  superseded: CharacterCard
  /** Which of the supplied fields actually differed from the superseded value. */
  changed: EditableCardField[]
}

/**
 * Total order for library listings: display name, then id as the tiebreak.
 * Code-unit comparison, so the order is a property of the records alone.
 *
 * The tiebreak never has to answer "equal": both records come from one table's
 * entries, where `id` is the key, so two distinct records cannot share one.
 * @param left - the earlier record in the current arrangement.
 * @param right - the later record in the current arrangement.
 * @returns negative or positive per the `Array.prototype.sort` contract.
 */
function byNameThenId(
  left: { name: string; id: string },
  right: { name: string; id: string },
): number {
  if (left.name !== right.name) return left.name < right.name ? -1 : 1
  return left.id < right.id ? -1 : 1
}

/**
 * Total order for one character's memories: write stamp, then id as the
 * tiebreak. Code-unit comparison, so the order is a property of the records
 * alone; see {@link CharacterLibraryStore.peekMemories} for why the tiebreak
 * is not chronological, and {@link byNameThenId} for why it never answers
 * "equal".
 * @param left - the earlier record in the current arrangement.
 * @param right - the later record in the current arrangement.
 * @returns negative or positive per the `Array.prototype.sort` contract.
 */
function byCreatedAtThenId(left: CharacterMemory, right: CharacterMemory): number {
  if (left.createdAt !== right.createdAt) return left.createdAt - right.createdAt
  return left.id < right.id ? -1 : 1
}

export default CharacterLibraryStore
