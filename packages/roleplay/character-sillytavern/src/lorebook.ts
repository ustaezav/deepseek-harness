/**
 * World-info codec: a SillyTavern world-info document to a library lorebook
 * and back, and the same for a lorebook embedded in a character card.
 *
 * The two carry the same entries in different containers. The standalone
 * file's `entries` is an object keyed by decimal index; a card's embedded
 * `character_book.entries` is an array, as the V2 spec declares it. Both read
 * through the same entry parser, so an entry means the same thing whichever
 * file it arrived in.
 * @module @deepseek-ai/dsh-roleplay-character-sillytavern/src/lorebook
 */

import type { JsonValue } from '@deepseek-ai/dsh-session/types'
import { LorebookEntryId, LorebookId } from '@deepseek-ai/dsh-roleplay-character'
import type { Lorebook, LorebookEntry } from '@deepseek-ai/dsh-roleplay-character'
import { DSH_EXTENSION_KEY } from './types.ts'
import type { CharacterBookDocument, WorldInfoDocument } from './types.ts'

/** The entry members this harness models by name; everything else is unmapped. */
const MAPPED_ENTRY_KEYS = ['keys', 'content', 'enabled', 'enable', 'insertion_order', 'extensions'] as const

/** The book-level members this harness models by name; everything else is unmapped. */
const MAPPED_BOOK_KEYS = ['name', 'description', 'entries', 'extensions'] as const

/** What this harness stores under its own extensions key on each entry. */
interface EntryBookkeeping {
  /** The document index this entry arrived under, so export writes it back there. */
  index: string
  /** The entry's stored identity, for an export/import cycle that returns the same record. */
  id: string
  /** Every entry member this harness does not model, exactly as it arrived. */
  unmapped: Record<string, JsonValue>
}

/** One parsed entry with the ordering keys the caller sorts on. */
interface OrderedEntry {
  /** The index the entry arrived under, numeric for a standalone file and positional for a card's array. */
  index: string
  /** The entry's `insertion_order`. */
  order: number
  /** The parsed entry. */
  record: LorebookEntry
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
 * Every member of a record the caller does not model by name.
 * @param record - the source object.
 * @param mapped - the member names that are modelled.
 * @returns the rest, in the order they appeared.
 */
function unmappedOf(record: Record<string, JsonValue>, mapped: readonly string[]): Record<string, JsonValue> {
  const unmapped: Record<string, JsonValue> = {}
  for (const [key, value] of Object.entries(record)) {
    if (!mapped.includes(key)) unmapped[key] = value
  }
  return unmapped
}

/**
 * Parse one entry out of either container.
 * @param index - the index the entry arrived under; a decimal key in a standalone file, the array position in a card.
 * @param source - the entry object.
 * @returns the entry with its ordering keys.
 */
function parseEntry(index: string, source: unknown): OrderedEntry {
  const entry = objectOf(source)
  const unmapped = unmappedOf(entry, MAPPED_ENTRY_KEYS)
  const raw = objectOf(entry['extensions'])
  const ours = objectOf(raw[DSH_EXTENSION_KEY])
  const extensions = withoutOurs(raw)
  const storedId = ours['id']
  const entryId = typeof storedId === 'string' && storedId.length > 0 ? storedId : index
  const bookkeeping: EntryBookkeeping = { index, id: entryId, unmapped }
  const insertionOrder = typeof entry['insertion_order'] === 'number' ? entry['insertion_order'] : 0
  // `enable` is the world-info spelling; `enabled` is the card book's. Accept
  // both, because an export from either surface lands in this same reader.
  const enabledValue = entry['enabled'] ?? entry['enable']
  const record: LorebookEntry = {
    id: LorebookEntryId(entryId),
    keys: Array.isArray(entry['keys'])
      ? entry['keys'].filter((key): key is string => typeof key === 'string')
      : [],
    content: typeof entry['content'] === 'string' ? entry['content'] : '',
    enabled: typeof enabledValue === 'boolean' ? enabledValue : true,
    insertionOrder,
    extensions: {
      ...extensions,
      [DSH_EXTENSION_KEY]: { ...bookkeeping },
    },
  }
  return { index, order: insertionOrder, record }
}

/**
 * The total order the format's own readers apply: `insertion_order`, then the
 * numeric index, so two entries sharing an order keep the arrangement the
 * file gave them.
 * @param parsed - the entries as they were read.
 * @returns the entries in injection order.
 */
function inReadOrder(parsed: readonly OrderedEntry[]): LorebookEntry[] {
  return [...parsed]
    .sort((left, right) => left.order !== right.order
      ? left.order - right.order
      : Number(left.index) - Number(right.index))
    .map(item => item.record)
}

/**
 * Serialize one entry back to its document form, with its unmapped members at
 * the positions they came from.
 * @param entry - the stored entry.
 * @param position - the entry's position in the lorebook, used when it carries no arrival index.
 * @returns the arrival index and the entry object.
 */
function serializeEntry(entry: LorebookEntry, position: number): { index: string; body: Record<string, JsonValue> } {
  const ours = objectOf(entry.extensions[DSH_EXTENSION_KEY])
  const extensions = withoutOurs({ ...entry.extensions })
  const index = typeof ours['index'] === 'string' ? ours['index'] : String(position)
  return {
    index,
    body: {
      ...objectOf(ours['unmapped']),
      keys: [...entry.keys],
      content: entry.content,
      enabled: entry.enabled,
      insertion_order: entry.insertionOrder,
      extensions: {
        ...extensions,
        [DSH_EXTENSION_KEY]: { index, id: String(entry.id) },
      },
    },
  }
}

/**
 * Parse one standalone world-info document into a library lorebook.
 * @param document - the parsed world-info JSON.
 * @param id - the identity to store the lorebook under.
 * @param name - the display name; the format carries none.
 * @returns the lorebook record.
 */
export function parseLorebook(document: unknown, id: string, name: string): Lorebook {
  const envelope = objectOf(document)
  if (typeof envelope['entries'] !== 'object' || envelope['entries'] === null || Array.isArray(envelope['entries'])) {
    throw new TypeError('malformed world info: `entries` must be an object keyed by index')
  }
  const entries = objectOf(envelope['entries'])
  const parsed = Object.entries(entries).map(([index, source]) => parseEntry(index, source))
  return {
    id: LorebookId(id),
    name,
    description: typeof envelope['description'] === 'string' ? envelope['description'] : '',
    entries: inReadOrder(parsed),
    extensions: {},
  }
}

/**
 * Serialize one library lorebook back to a standalone world-info document.
 *
 * Each entry returns to the document index it arrived under; an entry
 * authored here has none and takes its position in the entry array.
 * @param lorebook - the stored lorebook.
 * @returns the document, ready for `JSON.stringify`.
 */
export function serializeLorebook(lorebook: Lorebook): WorldInfoDocument {
  const entries: Record<string, Record<string, JsonValue>> = {}
  lorebook.entries.forEach((entry, position) => {
    const { index, body } = serializeEntry(entry, position)
    entries[index] = body
  })
  return { entries }
}

/**
 * Parse a character card's embedded `character_book` into a library lorebook.
 *
 * The embedded container names the book and its `entries` is an array, so the
 * array position is each entry's arrival index. Book-level members this
 * harness does not model — `scan_depth`, `token_budget`, `recursive_scanning`,
 * and whatever a later spec adds — are kept so export puts them back.
 * @param book - the card's `data.character_book` value.
 * @param id - the identity to store the lorebook under.
 * @param name - the display name to use when the book carries none.
 * @returns the lorebook record.
 */
export function parseCharacterBook(book: unknown, id: string, name: string): Lorebook {
  const envelope = objectOf(book)
  const entries = Array.isArray(envelope['entries']) ? envelope['entries'] : []
  const parsed = entries.map((source, position) => parseEntry(String(position), source))
  const bookName = envelope['name']
  const raw = objectOf(envelope['extensions'])
  return {
    id: LorebookId(id),
    name: typeof bookName === 'string' && bookName.length > 0 ? bookName : name,
    description: typeof envelope['description'] === 'string' ? envelope['description'] : '',
    entries: inReadOrder(parsed),
    extensions: {
      ...withoutOurs(raw),
      [DSH_EXTENSION_KEY]: { unmapped: unmappedOf(envelope, MAPPED_BOOK_KEYS) },
    },
  }
}

/**
 * Serialize one library lorebook back into a card's embedded form.
 *
 * Entries are written in the lorebook's own order rather than back to their
 * arrival indices: the container is an array, so position is the only index
 * it has.
 * @param lorebook - the stored lorebook.
 * @returns the `character_book` value for a card document.
 */
export function serializeCharacterBook(lorebook: Lorebook): CharacterBookDocument {
  const ours = objectOf(lorebook.extensions[DSH_EXTENSION_KEY])
  const extensions = withoutOurs({ ...lorebook.extensions })
  return {
    ...objectOf(ours['unmapped']),
    name: lorebook.name,
    description: lorebook.description,
    extensions,
    entries: lorebook.entries.map((entry, position) => serializeEntry(entry, position).body),
  }
}
