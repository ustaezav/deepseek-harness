/**
 * Pure record types of the character library. Field names follow the
 * SillyTavern V2/V3 character-card vocabulary wherever the two overlap, so a
 * later codec is a pure translation with no field renaming, and every record
 * carries an `extensions` passthrough so an import never has to drop data it
 * does not understand.
 *
 * @module @deepseek-ai/dsh-roleplay-character/types
 */

import type { JsonValue } from '@deepseek-ai/dsh-session/types'
import type { SceneEntry } from '@deepseek-ai/dsh-roleplay-scene/types'
import type { CharacterId, LorebookEntryId, LorebookId } from './brand.ts'

export type { CharacterId, LorebookEntryId, LorebookId } from './brand.ts'

/**
 * Unknown fields preserved verbatim across a read/write cycle. The library
 * never interprets these; they exist so importing a foreign card and
 * exporting it again is lossless.
 *
 * `JsonValue` rather than `unknown`: these records cross the durable boundary
 * and the Remote boundary, and both require a value that round-trips through
 * JSON losslessly. A field a codec cannot express as JSON was never going to
 * survive storage either.
 */
export type ExtensionFields = Readonly<Record<string, JsonValue>>

/** One stored character card. */
export interface CharacterCard {
  /** Stable identity; equals this record's storage key. */
  id: CharacterId
  /** Display name, and the name the model is told it is playing. */
  name: string
  /** Who the character is. The bulk of the rendered persona. */
  description: string
  /** Temperament and speech habits. */
  personality: string
  /** The situation the roleplay opens in. */
  scenario: string
  /** The character's opening message, offered to a session rather than sent automatically. */
  first_mes: string
  /** Example exchanges demonstrating the character's voice. */
  mes_example: string
  /** The card's own instruction override; a session-level override wins over it. */
  system_prompt?: string
  /** Instructions re-stated after the message history. */
  post_history_instructions?: string
  /** Alternative opening messages a user may pick instead of {@link CharacterCard.first_mes}. */
  alternate_greetings: string[]
  /** Free-form author tags used for filtering in the library. */
  tags: string[]
  /** Who authored the card. */
  creator: string
  /** Author-assigned version label; opaque to the library. */
  character_version: string
  /** Optional avatar as a `data:` URI, so a card is self-contained. */
  avatar?: string
  /**
   * The opening scene this card carries. A session seeds these as real
   * `scene/set` events the first time it selects this card; the card itself
   * is never the live scene.
   */
  initialScene: SceneEntry[]
  /** Unknown fields preserved verbatim. */
  extensions: ExtensionFields
  /** Unix epoch milliseconds of the first write. */
  createdAt: number
  /** Unix epoch milliseconds of the most recent write. */
  updatedAt: number
}

/** One keyword-triggered lorebook entry. */
export interface LorebookEntry {
  /** Stable identity, unique within the owning lorebook. */
  id: LorebookEntryId
  /** Keywords that trigger this entry; matched case-insensitively against recent messages. */
  keys: string[]
  /** The text injected when a key matches. */
  content: string
  /** Whether the entry participates in matching at all. */
  enabled: boolean
  /** Ascending sort weight deciding the order of several matched entries. */
  insertionOrder: number
  /** Unknown fields preserved verbatim. */
  extensions: ExtensionFields
}

/** One stored lorebook: a named, ordered set of keyword-triggered entries. */
export interface Lorebook {
  /** Stable identity; equals this record's storage key. */
  id: LorebookId
  /** Display name. */
  name: string
  /** What the lorebook covers, for the author's own benefit. */
  description: string
  /** The entries, in author order; {@link LorebookEntry.insertionOrder} decides injection order. */
  entries: LorebookEntry[]
  /** Unknown fields preserved verbatim. */
  extensions: ExtensionFields
}

/**
 * A character card as an author supplies it. The library owns both
 * timestamps: `createdAt` is preserved from any existing record and
 * `updatedAt` is stamped on every write, so a caller cannot backdate either.
 */
export type CharacterCardInput = Omit<CharacterCard, 'createdAt' | 'updatedAt'>
