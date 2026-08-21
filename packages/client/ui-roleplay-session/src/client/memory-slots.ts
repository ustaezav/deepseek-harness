/**
 * Props of the memory verify gate, and the two callbacks the panel resolves
 * over the extraction Remotes.
 *
 * Kept out of `slots.ts` so the gate's own contract is readable beside the
 * component that implements it, and so a later move to its own package is a
 * file move rather than an untangling.
 */
import type { AcceptedProposal, MemoryProposal } from '@deepseek-ai/dsh-roleplay-memory-extract/types'
import type { Translate } from './slots.ts'

export type {
  AcceptedProposal,
  MemoryProposal,
  ProposedCardEdit,
  ProposedMemory,
} from '@deepseek-ai/dsh-roleplay-memory-extract/types'

/** What the gate needs from the Host, resolved in the panel's apply closure. */
export interface MemoryGateInjected {
  /**
   * Condense this session into a proposal. Writes nothing; the result carries
   * the character it was generated about, so a card switched mid-flight is
   * detectable rather than silently written over.
   */
  propose: () => Promise<MemoryProposal>
  /** Write the parts the person checked. */
  applyMemories: (accepted: AcceptedProposal) => Promise<void>
}

/**
 * Props of the gate modal. It takes a resolved proposal and two verbs and
 * holds no `ctx`, so it is testable without a client assembly.
 */
export interface MemoryGateProps {
  /** The proposal to review. */
  proposal: MemoryProposal
  /** The copy seat for this namespace. */
  t: Translate
  /** Write the checked parts; rejects with the Host's own message. */
  onApply: (accepted: AcceptedProposal) => Promise<void>
  /** Dismiss the gate, writing nothing. */
  onClose: () => void
}
