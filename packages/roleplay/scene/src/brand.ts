/** Scene-entry identifier brand. @module @deepseek-ai/dsh-roleplay-scene/brand */

import type { Branded } from '@deepseek-ai/dsh-brand'

/** Opaque identity of one scene entry, stable across updates and removals. */
export type SceneEntryId = Branded<'SceneEntryId'>

/**
 * Brand a scene-entry identity minted by a card author, a tool call, or an import.
 * @param value - opaque non-empty identity string.
 * @returns the same string, branded; no validation is performed.
 */
export function SceneEntryId(value: string): SceneEntryId {
  return value as SceneEntryId
}
