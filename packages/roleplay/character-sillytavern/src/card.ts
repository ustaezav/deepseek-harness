/**
 * Character-card JSON codec: a SillyTavern V2 or V3 document to a library
 * card and back, losslessly.
 *
 * "Losslessly" is a structural claim, not an aspiration. Every `data` member
 * this harness does not model is kept verbatim, and export puts it back where
 * it was, so a field a future spec adds survives a round-trip through a
 * library that has never heard of it.
 * @module @deepseek-ai/dsh-roleplay-character-sillytavern/src/card
 */

import type { JsonValue } from '@deepseek-ai/dsh-session/types'
import { CharacterId } from '@deepseek-ai/dsh-roleplay-character'
import type { CharacterCard, CharacterCardInput } from '@deepseek-ai/dsh-roleplay-character'
import { SceneEntryId } from '@deepseek-ai/dsh-roleplay-scene'
import type { SceneEntry } from '@deepseek-ai/dsh-roleplay-scene'
import type { Lorebook } from '@deepseek-ai/dsh-roleplay-character'
import { serializeCharacterBook } from './lorebook.ts'
import { CARD_SPECS, DSH_EXTENSION_KEY } from './types.ts'
import type { CardDocument, CardSpec } from './types.ts'

/** The `data` members this harness models by name; everything else is unmapped. */
const MAPPED_KEYS = [
  'name', 'description', 'personality', 'scenario', 'first_mes', 'mes_example',
  'system_prompt', 'post_history_instructions', 'alternate_greetings', 'tags',
  'creator', 'character_version', 'extensions',
] as const

/** What this harness stores under its own extensions key while a card is in the library. */
interface ImportBookkeeping {
  /** The spec the card arrived as, so export re-emits the same one. */
  spec: CardSpec
  /** The version string the producing tool wrote, preserved verbatim. */
  spec_version: string
  /** Every `data` member this harness does not model, exactly as it arrived. */
  unmapped: Record<string, JsonValue>
  /**
   * The library lorebook this card's embedded `character_book` was imported
   * into, when it had one. Absent for a card with no embedded book, and for a
   * card parsed outside the import service, which has no library to put one in.
   */
  lorebookId?: string
}

/**
 * Read one plain object off an unknown value.
 * @param value - the candidate.
 * @returns the object, or an empty one for anything else.
 */
function objectOf(value: unknown): Record<string, JsonValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? { ...value as Record<string, JsonValue> }
    : {}
}

/**
 * One extensions record with this harness's own namespaced member removed, so
 * the caller can rebuild it without carrying the previous trip's bookkeeping.
 * @param record - the document's or the card's extensions.
 * @returns every other member, in the same order.
 */
function withoutOurs(record: Record<string, JsonValue>): Record<string, JsonValue> {
  const { [DSH_EXTENSION_KEY]: _ours, ...rest } = record
  return rest
}

/**
 * Read a string field, accepting an absent one as empty.
 * @param data - the card's `data` member.
 * @param key - the field name.
 * @returns the string, or `''`.
 */
function stringOf(data: Record<string, JsonValue>, key: string): string {
  const value = data[key]
  return typeof value === 'string' ? value : ''
}

/**
 * Read a string-array field, dropping non-string members rather than failing:
 * a card whose `tags` carries a stray number is still a readable card, and the
 * member survives in `unmapped` only if the whole field was unmapped.
 * @param data - the card's `data` member.
 * @param key - the field name.
 * @returns the strings, in document order.
 */
function stringsOf(data: Record<string, JsonValue>, key: string): string[] {
  const value = data[key]
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/**
 * Read the opening scene this harness wrote under its own extensions key.
 * A foreign card has none, and gets an empty opening scene.
 * @param ours - the parsed `dsh_roleplay` extensions member.
 * @returns the entries, in the order they were written.
 */
function initialSceneOf(ours: Record<string, JsonValue>): SceneEntry[] {
  const value = ours['initialScene']
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    const entry = objectOf(item)
    const id = entry['id']
    if (typeof id !== 'string' || id.length === 0) return []
    return [{
      id: SceneEntryId(id),
      type: typeof entry['type'] === 'string' ? entry['type'] : 'prop',
      name: typeof entry['name'] === 'string' ? entry['name'] : id,
      description: typeof entry['description'] === 'string' ? entry['description'] : '',
    }]
  })
}

/**
 * Parse one character-card document into a library card.
 *
 * The format has no identity field, so the caller supplies one — but only
 * when it is needed: a card this harness exported carries its own id under
 * the namespaced extensions key, and that one wins, which is what makes an
 * export/import cycle return the same record rather than a copy. `mintId`
 * therefore runs for a foreign card and not for one coming home.
 * @param document - the parsed card JSON.
 * @param mintId - supplies an identity for a card that carries none, given its name.
 * @returns the card as an author would have supplied it, without timestamps.
 */
export function parseCard(document: unknown, mintId: (name: string) => string): CharacterCardInput {
  const envelope = objectOf(document)
  const spec = envelope['spec']
  if (typeof spec !== 'string' || !(spec in CARD_SPECS)) {
    throw new TypeError(
      `unsupported character card: \`spec\` must be one of ${Object.keys(CARD_SPECS).join(', ')} (got ${JSON.stringify(spec)})`,
    )
  }
  if (typeof envelope['data'] !== 'object' || envelope['data'] === null || Array.isArray(envelope['data'])) {
    throw new TypeError('malformed character card: `data` must be an object')
  }
  const data = objectOf(envelope['data'])
  const name = stringOf(data, 'name')
  if (name.length === 0) {
    throw new TypeError('malformed character card: `data.name` must be a non-empty string')
  }
  const raw = objectOf(data['extensions'])
  const ours = objectOf(raw[DSH_EXTENSION_KEY])
  const extensions = withoutOurs(raw)
  const unmapped: Record<string, JsonValue> = {}
  for (const [key, value] of Object.entries(data)) {
    if (!(MAPPED_KEYS as readonly string[]).includes(key)) unmapped[key] = value
  }
  const linkedId = ours['lorebookId']
  const bookkeeping: ImportBookkeeping = {
    spec: spec as CardSpec,
    spec_version: typeof envelope['spec_version'] === 'string' ? envelope['spec_version'] : CARD_SPECS[spec as CardSpec],
    unmapped,
    ...typeof linkedId === 'string' && linkedId.length > 0 ? { lorebookId: linkedId } : {},
  }
  const storedId = ours['id']
  const card: CharacterCardInput = {
    id: CharacterId(typeof storedId === 'string' && storedId.length > 0 ? storedId : mintId(name)),
    name,
    description: stringOf(data, 'description'),
    personality: stringOf(data, 'personality'),
    scenario: stringOf(data, 'scenario'),
    first_mes: stringOf(data, 'first_mes'),
    mes_example: stringOf(data, 'mes_example'),
    alternate_greetings: stringsOf(data, 'alternate_greetings'),
    tags: stringsOf(data, 'tags'),
    creator: stringOf(data, 'creator'),
    character_version: stringOf(data, 'character_version'),
    initialScene: initialSceneOf(ours),
    extensions: { ...extensions, [DSH_EXTENSION_KEY]: { ...bookkeeping } },
  }
  const systemPrompt = data['system_prompt']
  const postHistory = data['post_history_instructions']
  return {
    ...card,
    ...typeof systemPrompt === 'string' ? { system_prompt: systemPrompt } : {},
    ...typeof postHistory === 'string' ? { post_history_instructions: postHistory } : {},
  }
}

/**
 * The library lorebook a card's embedded `character_book` was imported into.
 * @param card - the stored card.
 * @returns the lorebook identity, or null for a card with no embedded book.
 */
export function linkedLorebookId(card: CharacterCard | CharacterCardInput): string | null {
  const linked = objectOf(card.extensions[DSH_EXTENSION_KEY])['lorebookId']
  return typeof linked === 'string' && linked.length > 0 ? linked : null
}

/**
 * The lorebook a card document carries inside itself.
 * @param document - the parsed card JSON.
 * @returns the `data.character_book` value, or null when the card has none.
 */
export function embeddedBook(document: unknown): JsonValue | null {
  const book = objectOf(objectOf(document)['data'])['character_book']
  return typeof book === 'object' && book !== null && !Array.isArray(book) ? book : null
}

/**
 * Serialize one library card back to a character-card document.
 *
 * A card that arrived as V3 leaves as V3, with its unmapped members back at
 * the positions they came from. A card authored here leaves as V2, the spec
 * every reader understands.
 *
 * The linked lorebook, when the caller supplies it, is written as
 * `data.character_book` and replaces the copy the card arrived with — so a
 * book edited in the library leaves in the state the library holds, not the
 * state it was imported in. Without it the arrival copy is what ships, which
 * is what keeps an export honest after the lorebook has been deleted.
 * @param card - the stored card.
 * @param book - the card's linked library lorebook, when it has one.
 * @returns the document, ready for `JSON.stringify` or a PNG chunk.
 */
export function serializeCard(
  card: CharacterCard | CharacterCardInput,
  book?: Lorebook,
): CardDocument {
  const ours = objectOf(card.extensions[DSH_EXTENSION_KEY])
  const extensions = withoutOurs({ ...card.extensions })
  const spec = typeof ours['spec'] === 'string' && ours['spec'] in CARD_SPECS
    ? ours['spec'] as CardSpec
    : 'chara_card_v2'
  const specVersion = typeof ours['spec_version'] === 'string' ? ours['spec_version'] : CARD_SPECS[spec]
  const unmapped = objectOf(ours['unmapped'])
  const linked = linkedLorebookId(card)
  return {
    spec,
    spec_version: specVersion,
    data: {
      ...unmapped,
      name: card.name,
      description: card.description,
      personality: card.personality,
      scenario: card.scenario,
      first_mes: card.first_mes,
      mes_example: card.mes_example,
      ...card.system_prompt === undefined ? {} : { system_prompt: card.system_prompt },
      ...card.post_history_instructions === undefined
        ? {}
        : { post_history_instructions: card.post_history_instructions },
      alternate_greetings: [...card.alternate_greetings],
      tags: [...card.tags],
      creator: card.creator,
      character_version: card.character_version,
      ...book === undefined ? {} : { character_book: serializeCharacterBook(book) },
      extensions: {
        ...extensions,
        [DSH_EXTENSION_KEY]: {
          id: String(card.id),
          initialScene: card.initialScene.map(entry => ({ ...entry })),
          ...linked === null ? {} : { lorebookId: linked },
        },
      },
    },
  }
}
