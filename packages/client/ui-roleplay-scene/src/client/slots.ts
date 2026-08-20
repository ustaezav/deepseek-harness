/**
 * Slot contract of the roleplay scene surfaces: the injected face the view
 * tab receives, its composed component props, and the props of the transcript
 * badge. Both target slots are declared by ui-conversation (its view ring and
 * its keyed chat-node seat), so this package declares no slot of its own.
 *
 * The live scene is NOT part of the injected face — it arrives through
 * `useProjection('scene')` (the framework standard kit). Inject carries only
 * the card's opening scene and the one write verb.
 */
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: pulls ui-conversation's SlotMap merge (the view ring and the chat-node seat).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: the `scene` SessionProjectionMap key merge (the domain's pure outlet).
import type {} from '@deepseek-ai/dsh-roleplay-scene/types'

/**
 * One scene entry as the browser reads it. Structurally the Host's
 * `SceneEntry` with its branded id widened to `string`: a browser mints no
 * ids, it displays the ones the log gave it.
 */
export interface SceneRow {
  /** The entry's stable identity. */
  id: string
  /** Free-form kind; the panel groups by it and the badge shows it. */
  type: string
  /** Short subject label. */
  name: string
  /** The subject's current state, in prose. */
  description: string
}

/**
 * What the scene panel needs from the Host. A rejected promise is a failed
 * operation; the panel shows it rather than swallowing it.
 */
export interface RoleplaySceneInjected {
  /**
   * The selected card's opening scene, empty when this session plays no card.
   * Read before offering to re-seed, so the confirmation can name exactly
   * which live entries the write would replace.
   */
  openingScene: () => Promise<SceneRow[]>
  /** Write the card's opening scene over the live one. */
  reseed: () => Promise<void>
}

/** Full props of the scene view tab: the standard session kit, the Host callbacks, and the copy. */
export type ScenePanelProps =
  PropsRuntime<'conversation.view'>
  & RoleplaySceneInjected
  & PropsLocale<'roleplayScene'>

/**
 * Props of the panel body: the live scene, the Host callbacks, and the copy —
 * and nothing else. Stated explicitly rather than derived from the registered
 * component's props, because the body reads none of the session standard kit
 * and a derived type would force every caller to supply it.
 */
export type ScenePanelBodyProps =
  RoleplaySceneInjected
  & PropsLocale<'roleplayScene'>
  & {
    /** The session's folded scene, `undefined` while the projection is absent. */
    live: SceneRow[] | undefined
  }

/**
 * The framework's translate seat for this namespace, named once so the
 * package's leaf components take it as a plain prop instead of each
 * re-deriving the locale share.
 */
export type Translate = ScenePanelProps['t']
