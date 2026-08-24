/**
 * Pure types of this package's two auxiliary calls: what the extraction may
 * propose, what a person may accept, and the ONE home of the
 * `roleplay/memory-request` and `roleplay/opening-request` durable event
 * declarations. Free of this package's value imports, so the browser gate
 * reads the same records the Host writes without pulling a Host service into a
 * client program.
 *
 * @module @deepseek-ai/dsh-roleplay-character-llm/types
 */

import type { Message } from '@deepseek-ai/dsh-llm'
import type { CharacterId, EditableCardField } from '@deepseek-ai/dsh-roleplay-character/types'

export type { CharacterId, EditableCardField } from '@deepseek-ai/dsh-roleplay-character/types'

/** The memory kinds the extraction may propose; `card-edit` is written by the apply path alone. */
export type ProposedMemoryKind = 'summary' | 'promise' | 'achievement'

/** One durable memory the extraction suggests a character keep. */
export interface ProposedMemory {
  /** Which section of the injected block this would render under. */
  kind: ProposedMemoryKind
  /** Short label the gate shows and the injected block heads the text with. */
  title: string
  /** The remembered text, macro-expanded and checked but not yet stored. */
  content: string
}

/** One card-field edit the extraction suggests. */
export interface ProposedCardEdit {
  /** Which whitelisted field the edit would write. */
  field: EditableCardField
  /** The stored value read when the proposal was generated. */
  before: string
  /** The value the edit would write. */
  after: string
  /** Why the model believes the session changed the character. */
  reason: string
}

/**
 * One extraction result. It carries the character it was generated about, so a
 * user who switches cards between proposing and applying is rejected rather
 * than silently writing one character's history onto another.
 */
export interface MemoryProposal {
  /** The card this proposal is about; `apply` rejects a mismatch with the live selection. */
  characterId: CharacterId
  /** The free-text memories the model proposed, in the order it returned them. */
  memories: ProposedMemory[]
  /** The card-field edits the model proposed, at most one per field. */
  cardEdits: ProposedCardEdit[]
}

/** One card-field edit a person checked in the gate. */
export interface AcceptedCardEdit {
  /** Which whitelisted field to write. */
  field: EditableCardField
  /** The value to write. `before` is deliberately absent: the audit record takes it from the atomic update. */
  after: string
}

/** Exactly the parts of one proposal a person accepted. */
export interface AcceptedProposal {
  /** The card the proposal was generated about. */
  characterId: CharacterId
  /** The free-text memories to store. */
  memories: ProposedMemory[]
  /** The card-field edits to write. */
  cardEdits: AcceptedCardEdit[]
}

/** What one apply actually wrote. */
export interface AppliedProposal {
  /** How many free-text memories were stored. */
  memories: number
  /** Which card fields were written, in the order they were applied. */
  cardEdits: EditableCardField[]
}

/** Exact model-visible request recorded before one memory-extraction dispatch. */
export interface RoleplayMemoryRequestEventData {
  /** The character the proposal is about. */
  readonly characterId: string
  /** Exact auxiliary LLM route. */
  readonly route: { provider: string; model: string }
  /** Exact auxiliary system prompt; absent for a system-less request. */
  readonly system?: string
  /** Exact auxiliary message list, after the input ceiling dropped any oldest messages. */
  readonly messages: Message[]
  /** Exact auxiliary output-token cap; absent when the request carried none. */
  readonly maxTokens?: number
}

/** Exact model-visible request recorded before one opening-compose dispatch. */
export interface RoleplayOpeningRequestEventData {
  /** The character the opening is for. */
  readonly characterId: string
  /** Exact auxiliary LLM route. */
  readonly route: { provider: string; model: string }
  /** Exact auxiliary message list. */
  readonly messages: Message[]
  /** Exact auxiliary output-token cap; absent when the request carried none. */
  readonly maxTokens?: number
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * Log-only pre-dispatch record of one memory-extraction model request.
     * `deriveMessages()` ignores it, so it never enters a later request; it
     * exists because every model request built from a session must be
     * reconstructable from that session's log.
     * @param characterId - the character the proposal is about.
     * @param route - the exact auxiliary provider and model.
     * @param system - the exact auxiliary system prompt, when the request carried one.
     * @param messages - the exact auxiliary message list as dispatched.
     * @param maxTokens - the exact auxiliary output-token cap, when the request carried one.
     * @dshScopeScan unsupported
     */
    'roleplay/memory-request': RoleplayMemoryRequestEventData
    /**
     * Log-only pre-dispatch record of one opening-compose model request.
     * `deriveMessages()` ignores it, so it never enters a later request; it
     * exists because every model request built from a session must be
     * reconstructable from that session's log. It carries no flag for whether
     * the person supplied an instruction: that is readable from `messages` in
     * this same record, and a second representation of one fact can only drift
     * from the first.
     * @param characterId - the character the opening is for.
     * @param route - the exact auxiliary provider and model.
     * @param messages - the exact auxiliary message list as dispatched.
     * @param maxTokens - the exact auxiliary output-token cap, when the request carried one.
     * @dshScopeScan unsupported
     */
    'roleplay/opening-request': RoleplayOpeningRequestEventData
  }
}
