/**
 * The SillyTavern document types this codec reads and writes, and the
 * namespaced extensions key that carries what the format has no field for.
 * Free of this package's value imports, so a consumer that only needs the
 * document shapes takes no runtime dependency.
 *
 * @module @deepseek-ai/dsh-roleplay-character-sillytavern/types
 */

import type { JsonValue } from '@deepseek-ai/dsh-session/types'

/** The two card specs this codec accepts, and the version each declares. */
export const CARD_SPECS = {
  chara_card_v2: '2.0',
  chara_card_v3: '3.0',
} as const

/** A recognised card spec identifier. */
export type CardSpec = keyof typeof CARD_SPECS

/**
 * The extensions key this harness owns, in both directions.
 *
 * Every SillyTavern-compatible tool carries unknown `extensions` members
 * through untouched — that convention is what this codec relies on for
 * lossless round-trips — so a namespaced key is where a field the format has
 * no home for can live without colliding with another tool's.
 */
export const DSH_EXTENSION_KEY = 'dsh_roleplay'

/**
 * One card document: the envelope every V2 and V3 card shares.
 *
 * `data` is left as an open record because the whole point of this codec is
 * that a key it does not know about survives the trip; the fields it does map
 * are read off it by name.
 */
export interface CardDocument {
  /** Spec identifier; anything outside {@link CARD_SPECS} is rejected. */
  spec: string
  /** Spec version as the producing tool wrote it. */
  spec_version: string
  /** Every card field, mapped or not. */
  data: Record<string, JsonValue>
}

/**
 * One standalone world-info document. Its `entries` is an object keyed by
 * decimal index rather than an array — the shape SillyTavern's world-info
 * export writes, and not the same shape as a card's embedded
 * `character_book.entries`, which is an array.
 */
export interface WorldInfoDocument {
  /** Entries by decimal index; the key is the tiebreak when two share an order. */
  entries: Record<string, Record<string, JsonValue>>
}

/**
 * One lorebook embedded in a character card, as `data.character_book`.
 *
 * Its `entries` is an array, unlike the standalone {@link WorldInfoDocument}
 * whose `entries` is an object keyed by decimal index. Left as an open record
 * for the same reason a card's `data` is: a member this codec does not model
 * still survives the trip.
 */
export type CharacterBookDocument = Record<string, JsonValue>

/** The formats one character card can be written as. */
export type CardExportFormat = 'json' | 'png'

/**
 * One exported file, as it crosses the Remote boundary. The bytes travel
 * base64-encoded because the wire is JSON, and the browser turns them back
 * into a blob to save.
 */
export interface ExportedFile {
  /** Suggested download filename, including its extension. */
  filename: string
  /** IANA media type, for the blob the browser builds. */
  mediaType: string
  /** The file's bytes, base64-encoded. */
  base64: string
}
