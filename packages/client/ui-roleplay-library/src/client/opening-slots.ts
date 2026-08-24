/**
 * Props of the opening picker, and the verbs the library page resolves over
 * the Host for it.
 *
 * Kept out of `slots.ts` so the picker's own contract is readable beside the
 * component that implements it, and a later move to its own package is a file
 * move rather than an untangling.
 */
import type { SessionOpening } from '@deepseek-ai/dsh-roleplay-character/types'
import type { Translate } from './slots.ts'

export type { OpeningOrigin, SessionOpening } from '@deepseek-ai/dsh-roleplay-character/types'

/**
 * The author-written openings one card carries, reduced to what the picker
 * renders. The panel holds this rather than the whole card, for the reason it
 * holds `RecordOption` rather than a whole library record.
 */
export interface CardOpenings {
  /** The card's own opening message, empty when it carries none. */
  greeting: string
  /** The card's alternate opening messages, in card order. */
  alternates: string[]
}

/**
 * The play flow the picker drives, resolved in the library's apply closure.
 *
 * It is three verbs rather than one because an opening can only be composed
 * against a session: `compose` appends its request record to one, and the card
 * the person clicked has none until the play begins. The closure holds the
 * play in progress so no component has to carry a session id.
 */
export interface OpeningPickerInjected {
  /**
   * Resolve the session this card would play in and hold it open.
   * @returns whether a session was available; `false` means there is nothing to play in.
   */
  beginPlay: (characterId: string) => Promise<boolean>
  /**
   * Compose a fresh opening for the play in progress. Writes nothing but the
   * request record: what a person accepts is recorded by {@link OpeningPickerInjected.commitPlay}.
   */
  composeOpening: (instruction?: string) => Promise<SessionOpening>
  /** Record the selection with the chosen opening and open the session. */
  commitPlay: (opening?: SessionOpening) => Promise<void>
  /** Abandon the play in progress, recording nothing. */
  cancelPlay: () => void
}

/**
 * Which opening a person chose. `null` means they chose nothing, and the
 * selection records the card's own opening exactly as it does today.
 */
export type OpeningChoice =
  | { kind: 'card' }
  | { kind: 'alternate'; index: number }
  | { kind: 'composed' }

/**
 * Props of the picker. It takes the card's own openings, the composed draft
 * when one is held, and three verbs, and holds no `ctx`, so it is testable
 * without a client assembly.
 */
export interface OpeningPickerProps {
  /** The openings the selected card already carries. */
  openings: CardOpenings
  /** The composed opening being reviewed, or `null` when none is held. */
  draft: SessionOpening | null
  /** Which option is selected. */
  choice: OpeningChoice
  /** Whether a compose call is in flight. */
  composing: boolean
  /** The Host's message from the last failed compose, or `null`. */
  failure: string | null
  /** The copy seat for this namespace. */
  t: Translate
  /** Select a different option. */
  onChoose: (choice: OpeningChoice) => void
  /** Compose a fresh opening, optionally steered by what the person typed. */
  onCompose: (instruction: string) => void
  /** Replace the held draft with the person's edit of it. */
  onEdit: (draft: SessionOpening) => void
  /** Record the chosen opening and start playing. */
  onAccept: () => void
  /** Dismiss the picker, recording nothing. */
  onCancel: () => void
  /** Whether the selection write is in flight. */
  starting: boolean
}
