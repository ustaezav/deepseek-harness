/**
 * Pure types of the roleplay scene domain: the `SceneEntry` record, the ONE
 * home of the `scene/set` and `scene/remove` durable event declarations, and
 * the `scene` projection-key declaration. Free of this package's value
 * imports so a consumer that only needs the record shape — the character
 * card's opening scene, for one — takes no runtime dependency.
 *
 * @module @deepseek-ai/dsh-roleplay-scene/types
 */

import type { SceneEntryId } from './brand.ts'

export type { SceneEntryId } from './brand.ts'

/**
 * One tracked subject of the current scene: who is present, where the scene
 * is set, what a character wears, and any other fact the model chooses to
 * keep. `type` is a merge-extensible vocabulary, not a closed union — the
 * tools accept any non-empty string and consumers switching on it need a
 * documented default arm.
 */
export interface SceneEntry {
  /** Stable identity; reusing it updates the entry rather than adding one. */
  id: SceneEntryId
  /** Free-form kind. Common values: `character`, `location`, `outfit`, `pose`, `prop`, `mood`. */
  type: string
  /** Short subject label, e.g. the character's or location's name. */
  name: string
  /** The current state of this subject, in prose. */
  description: string
}

/** Payload recorded when one scene entry is created or replaced. */
export interface SceneSetEventData {
  /** The whole entry after the change; a same-id entry is replaced outright. */
  entry: SceneEntry
}

/** Payload recorded when one scene entry leaves the scene. */
export interface SceneRemoveEventData {
  /** Identity of the entry to drop; an unknown id is a no-op on replay. */
  id: SceneEntryId
  /**
   * The entry's `type` at removal time. Carried on the event, not looked up,
   * so a transcript badge naming what left the scene stays a pure function of
   * the event it matched and renders identically on replay.
   */
  type: string
  /** The entry's `name` at removal time, carried for the same reason as {@link SceneRemoveEventData.type}. */
  name: string
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * One scene entry created or replaced, carried whole. Per-entry rather
     * than a whole-list snapshot because a scene is edited one subject at a
     * time; the projection folds the sequence by log `seq`, so replay is
     * deterministic. Log-only: `deriveMessages()` ignores it.
     */
    'scene/set': SceneSetEventData
    /**
     * One scene entry removed. Removal is explicit — nothing expires a scene
     * entry on its own. An id absent from the folded scene leaves the state
     * unchanged rather than failing, so a replayed log never diverges from
     * the live fold. Log-only: `deriveMessages()` ignores it.
     */
    'scene/remove': SceneRemoveEventData
  }
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /**
     * The session's whole current scene, sorted by `type` then `name` for
     * stable rendering. Empty before the first `scene/set`. Standing state:
     * unlike a todo plan it is never cleared by a new turn.
     */
    scene: SceneEntry[]
  }
}
