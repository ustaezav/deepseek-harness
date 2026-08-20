/**
 * The opening-scene seeder: which `scene/set` events a session owes a card
 * the first time it selects one. Pure and free of any service, so the caller
 * that owns the append path decides when to run it and this module stays
 * testable against a synthetic log.
 * @module @deepseek-ai/dsh-roleplay-scene/src/seed
 */

import type { SceneEntry, SceneSetEventData } from './types.ts'

/**
 * The `scene/set` payloads that seed one card's opening scene, or an empty
 * list when this session owes none.
 *
 * Three conditions must hold together, and each is read from the session log
 * rather than from memory, so a process restart between two selections
 * reaches the same answer:
 *
 * - the card carries an opening scene at all;
 * - the session's folded scene is still empty, so nothing the model built is
 *   overwritten;
 * - no earlier `roleplay/config` in this log named a character, so switching
 *   cards mid-session seeds nothing.
 *
 * Re-seeding after that is a deliberate user action, which states what it
 * overwrites before running.
 * @param initialScene - the selected card's opening scene.
 * @param foldedScene - the session's scene as the log currently folds it.
 * @param priorCardSelections - how many earlier `roleplay/config` events in this log named a character.
 * @returns one payload per opening entry, in card order; empty when any condition fails.
 */
export function seedEvents(
  initialScene: readonly SceneEntry[],
  foldedScene: readonly SceneEntry[],
  priorCardSelections: number,
): SceneSetEventData[] {
  if (foldedScene.length > 0 || priorCardSelections > 0) return []
  return reseedEvents(initialScene)
}

/**
 * The `scene/set` payloads for one card's opening scene, unconditionally.
 * The deliberate re-seed path: it replaces an entry the card names and leaves
 * every other entry standing, because the user asked for this card's opening
 * state and not for an empty scene.
 * @param initialScene - the selected card's opening scene.
 * @returns one payload per opening entry, in card order.
 */
export function reseedEvents(initialScene: readonly SceneEntry[]): SceneSetEventData[] {
  return initialScene.map(entry => ({ entry: { ...entry } }))
}
