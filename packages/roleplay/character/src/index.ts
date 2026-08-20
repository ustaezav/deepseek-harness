/**
 * The durable character library: character cards and lorebooks in one
 * `roleplay` storage domain, exposed in-process as `ctx.characterLibrary` and
 * to a browser through the same methods' `@Remote` declarations. Authoring is
 * a human action — no model-facing tool writes here.
 * @module @deepseek-ai/dsh-roleplay-character
 */

import { Context, Service } from '@deepseek-ai/cordis'
import type { KvTable } from '@deepseek-ai/dsh-storage-domain'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { characterCardSchema, lorebookSchema, roleplayDomainSpec } from './spec.ts'
import type { CharacterCard, CharacterCardInput, Lorebook } from './types.ts'
import type { CharacterId, LorebookId } from './brand.ts'

export type * from './types.ts'
export { CharacterId, LorebookEntryId, LorebookId } from './brand.ts'
export { expandCardMacros } from './macros.ts'
export { renderCardContext, renderCardPrompt } from './render.ts'
export {
  characterCardSchema,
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
 * Storage-domain library of character cards and lorebooks. It owns the two
 * record sets and offers only CRUD over them; every roleplay behaviour built
 * on a card lives in a consumer package.
 */
export class CharacterLibraryStore extends TypertRemoteService {
  static inject = ['storageDomain']

  private characters?: KvTable<CharacterId, CharacterCard>
  private lorebooks?: KvTable<LorebookId, Lorebook>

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
   * Delete one character card. A session that already selected the card keeps
   * its logged selection; this removes only the library record.
   * @param id - the card's identity.
   * @returns `true` when a record existed, `false` when it was already absent.
   */
  @Remote('deleteCharacter')
  deleteCharacter(id: CharacterId): Promise<boolean> {
    return this.requireCharacters().delete(id)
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
}

/**
 * Total order for library listings: display name, then id as the tiebreak.
 * Code-unit comparison, so the order is a property of the records alone.
 * @param left - the earlier record in the current arrangement.
 * @param right - the later record in the current arrangement.
 * @returns negative, zero, or positive per the `Array.prototype.sort` contract.
 */
function byNameThenId(
  left: { name: string; id: string },
  right: { name: string; id: string },
): number {
  if (left.name !== right.name) return left.name < right.name ? -1 : 1
  if (left.id === right.id) return 0
  return left.id < right.id ? -1 : 1
}

export default CharacterLibraryStore
