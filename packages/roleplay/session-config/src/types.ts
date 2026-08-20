/**
 * Pure types of the per-session roleplay selection: the selection record, the
 * ONE home of the `roleplay/config` durable event declaration, and the
 * `roleplayConfig` projection-key declaration. Free of this package's value
 * imports, so the browser panel reads the same record the host writes without
 * pulling a host service into a client program.
 *
 * @module @deepseek-ai/dsh-roleplay-session-config/types
 */

import type { CharacterId, LorebookId } from '@deepseek-ai/dsh-roleplay-character/types'

export type { CharacterId, LorebookId } from '@deepseek-ai/dsh-roleplay-character/types'

/**
 * What one session has chosen to play. A whole-value snapshot: every write
 * carries the complete selection, so replay is last-wins and no field needs a
 * merge rule.
 *
 * Every field is model-visible — it decides the system prompt, the character
 * description injected into the conversation, and the lore the model reads —
 * which is why this lives in the session log rather than in settings or in
 * storage.
 */
export interface RoleplayConfig {
  /** The card this session plays, or `null` for no card and the deployment's own persona. */
  characterId: CharacterId | null
  /**
   * Lorebooks whose entries may inject into this session's requests. Recorded
   * here and consumed by the keyword-injection consumer; a session that
   * composes no such consumer still replays the same selection.
   */
  lorebookIds: LorebookId[]
  /**
   * Whether the generic roleplay ruleset replaces this session's whole system
   * prompt. A session that has never chosen records `true`: the preset exists
   * to play characters, so its own prompt is the default, and a session with
   * no card selected still gets the ruleset rather than the deployment's
   * coding persona.
   */
  rulesetEnabled: boolean
  /** Replaces the built-in ruleset text for this session; `null` keeps the default. */
  rulesetOverride: string | null
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * The session's whole roleplay selection at one point in time. Written
     * only by the owning service's `set`, never by a model-facing tool: the
     * choice of who the model is playing is a human decision. Log-only:
     * `deriveMessages()` ignores it, and the selection reaches the model
     * through the ruleset section, the injected context messages, and the
     * skill registry instead.
     */
    'roleplay/config': RoleplayConfig
  }
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /**
     * The session's current roleplay selection, or `null` before the first
     * one. Standing session state: unlike a todo plan it is never cleared by
     * a new turn, because a selection outlives the turn that made it.
     */
    roleplayConfig: RoleplayConfig | null
  }
}
