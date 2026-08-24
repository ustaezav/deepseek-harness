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
import type { CharacterId, LorebookEntryId, LorebookId, MemoryId } from './brand.ts'

export type { CharacterId, LorebookEntryId, LorebookId, MemoryId } from './brand.ts'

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

/**
 * The character-card fields the memory-extraction path may ever write. Any
 * other field is rejected by that path; the library's own `putCharacter`
 * carries no whitelist and stays a general authoring method.
 */
export type EditableCardField = 'description' | 'personality' | 'scenario'

/** What every stored memory carries regardless of its kind. */
interface CharacterMemoryBase {
  /** Stable identity; equals this record's storage key. */
  id: MemoryId
  /** The card this memory belongs to; a memory naming an absent card is unreachable. */
  characterId: CharacterId
  /** Unix epoch milliseconds of the first write; stamped by the store, never by a caller. */
  createdAt: number
}

/**
 * One durable thing a character remembers.
 *
 * A closed union rather than a merge-extensible one: each arm renders
 * differently in the verify gate and in the injected character block, and
 * `card-edit` carries fields the other three do not. Every consumer switching
 * on `kind` ends in `assertNever`.
 *
 * `card-edit` is written only by the extraction apply path, as the audit trail
 * of an accepted card edit. It is never proposed as a memory in its own right
 * and never enters an injected block — the model plays the current card, and
 * being told how it used to differ is noise.
 */
export type CharacterMemory =
  | (CharacterMemoryBase & {
    /** A condensed account of what happened in one session. */
    kind: 'summary'
    /** Short label shown in the gate and above the injected text. */
    title: string
    /** The remembered text, macro-expanded and frozen at write. */
    content: string
  })
  | (CharacterMemoryBase & {
    /** A promise made and kept within one session; there is no pending state. */
    kind: 'promise'
    /** Short label shown in the gate and above the injected text. */
    title: string
    /** The remembered text, macro-expanded and frozen at write. */
    content: string
  })
  | (CharacterMemoryBase & {
    /** Something the roleplay established as achieved. */
    kind: 'achievement'
    /** Short label shown in the gate and above the injected text. */
    title: string
    /** The remembered text, macro-expanded and frozen at write. */
    content: string
  })
  | (CharacterMemoryBase & {
    /** The audit record of one accepted card edit; never injected. */
    kind: 'card-edit'
    /** Which whitelisted card field the edit wrote. */
    field: EditableCardField
    /** The exact text the atomic card update superseded, so the edit is reversible by hand. */
    before: string
    /** The exact text the edit wrote. */
    after: string
  })

/**
 * The memory kinds that reach a character block. `card-edit` is excluded by
 * type rather than by a runtime filter alone, so a renderer cannot read
 * `title` off an audit record and a new arm has to decide which side it is on.
 */
export type InjectableMemory = Exclude<CharacterMemory, { kind: 'card-edit' }>

/**
 * A memory as a caller supplies it; the store owns `createdAt`.
 *
 * `Omit` over a union collapses it to the members every arm shares, so the
 * distribution is written out. No such distributing helper exists in
 * `dsh-util` today, and adding one for a single use is an abstraction this
 * package does not need.
 */
export type CharacterMemoryInput =
  CharacterMemory extends infer M
    ? M extends CharacterMemory ? Omit<M, 'createdAt'> : never
    : never

/**
 * Where an opening's text came from, so the log does not claim a model wrote
 * what a card author did.
 *
 * A `card` or `alternate` opening keeps the card provenance constant on the
 * greeting it speaks, because the card author wrote that text. A `composed`
 * opening names the route that produced it, because a model did, and a replay
 * reading those fields may legitimately re-request it. An edited composed
 * opening stays `composed`: the model wrote the draft, the person adjusted it,
 * and a third category would name nothing the log needs to distinguish.
 */
export type OpeningOrigin =
  | { kind: 'card' }
  | { kind: 'alternate'; index: number }
  | { kind: 'composed'; provider: string; model: string }

/**
 * One opening a person may record for a session, however it was obtained.
 *
 * It lives here rather than beside the service that composes one because the
 * card already owns `first_mes`, `alternate_greetings`, and `initialScene`,
 * and a resolved opening is exactly those three fields' resolved form. The
 * placement is also what keeps the project-reference graph acyclic: the
 * selection service reads this type and must not reference the LLM package to
 * do it.
 */
export interface SessionOpening {
  /**
   * The character this opening was built for. The selection service rejects an
   * opening whose id differs from the selection being recorded, so a panel that
   * raced a card switch cannot put one character's words in another's mouth.
   */
  characterId: CharacterId
  /** The greeting the character speaks, macro-expanded and free of any surviving `{{` group. */
  greeting: string
  /** The scene the session starts in; replaces the card's `initialScene` for this session. */
  scene: SceneEntry[]
  /** Where the text came from. */
  origin: OpeningOrigin
}
