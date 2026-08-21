/**
 * Slot contract of the roleplay selection panel: the injected face the view
 * tab receives and its composed component props. The target slot is declared
 * by ui-conversation (its view ring), so this package declares no slot of its
 * own.
 *
 * The live selection is NOT part of this face — it arrives through
 * `useProjection('roleplayConfig')` (the framework standard kit). Inject
 * carries only the catalogs the pickers offer and the one write verb.
 */
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { MemoryGateInjected } from './memory-slots.ts'
// Type-only: pulls ui-conversation's SlotMap merge (the view ring).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: the `roleplayConfig` SessionProjectionMap key merge (the domain's pure outlet).
import type {} from '@deepseek-ai/dsh-roleplay-session-config/types'

/** One selectable library record, reduced to what a picker shows. */
export interface RecordOption {
  /** The record's id, sent back verbatim in the selection. */
  id: string
  /** Display name. */
  name: string
}

/**
 * What the panel needs from the Host. Each is a plain callback over a Remote
 * or the session catalog RPC, resolved in the apply closure. A rejected
 * promise is a failed operation; the panel shows it rather than swallowing
 * it, because a save that silently did nothing is the worst outcome a
 * selection surface can have.
 */
export interface RoleplaySessionInjected extends MemoryGateInjected {
  /** Every stored card, already ordered by the Host. */
  listCharacters: () => Promise<RecordOption[]>
  /** Every stored lorebook, already ordered by the Host. */
  listLorebooks: () => Promise<RecordOption[]>
  /** Record the whole replacement selection for this session. */
  save: (config: RoleplaySelection) => Promise<void>
}

/**
 * The selection as this panel edits it. Structurally the Host's
 * `RoleplayConfig` with its branded ids widened to `string`: a browser mints
 * no ids, it echoes back the ones a listing gave it, and the Host validates
 * every one against the library before recording it.
 */
export interface RoleplaySelection {
  /** The chosen card's id, or `null` for no card. */
  characterId: string | null
  /** Chosen lorebook ids, in listing order. */
  lorebookIds: string[]
  /** Whether the roleplay ruleset is this session's whole system prompt. */
  rulesetEnabled: boolean
  /** Replacement ruleset text, or `null` to keep the built-in one. */
  rulesetOverride: string | null
}

/** Full props of the roleplay view tab: the standard session kit, the Host callbacks, and the copy. */
export type RoleplayPanelProps =
  PropsRuntime<'conversation.view'>
  & RoleplaySessionInjected
  & PropsLocale<'roleplaySession'>

/**
 * Props of the panel body: the live selection, the Host callbacks, and the
 * copy — and nothing else. Stated explicitly rather than derived from the
 * registered component's props, because the body reads none of the session
 * standard kit and a derived type would force every caller to supply it.
 */
export type RoleplayPanelBodyProps =
  RoleplaySessionInjected
  & PropsLocale<'roleplaySession'>
  & {
    /** The session's recorded selection, `null` for none, `undefined` while absent. */
    live: RoleplaySelection | null | undefined
  }

/**
 * The framework's translate seat for this namespace, named once so the
 * package's leaf components take it as a plain prop instead of each
 * re-deriving the locale share.
 */
export type Translate = RoleplayPanelProps['t']
