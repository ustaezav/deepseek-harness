/**
 * Scene state to the text a model reads. Pure functions of the folded scene,
 * so the same scene always renders the same block and a snapshot can pin it.
 * @module @deepseek-ai/dsh-roleplay-scene/src/render
 */

import { frameSystemReminder } from '@deepseek-ai/dsh-llm'
import type { SceneEntry } from './types.ts'

/**
 * Render the current scene as one block, grouped by `type`.
 *
 * Every line leads with the entry's `id` in brackets. The id is the only
 * handle `scene_set` has for updating a subject in place, so a rendering that
 * hid it would leave the model inventing a fresh id for a subject already on
 * record and adding a duplicate entry instead of editing the one that exists.
 *
 * The entries arrive in the projection's own order (`type`, then `name`, then
 * `id`), so grouping is a single pass and the rendered text is a property of
 * the log alone. An empty scene renders the empty string.
 * @param entries - the folded scene, in projection order.
 * @returns the rendered block, or the empty string for an empty scene.
 */
export function renderScene(entries: readonly SceneEntry[]): string {
  if (entries.length === 0) return ''
  const lines: string[] = ['Current scene:']
  let group: string | null = null
  for (const entry of entries) {
    if (entry.type !== group) {
      group = entry.type
      lines.push('', `${group}:`)
    }
    lines.push(`- [${entry.id}] ${entry.name}: ${entry.description}`)
  }
  return lines.join('\n')
}

const ID_RULE =
  'Each line below begins with that entry\'s id in square brackets. To change a '
  + 'subject already listed, call `scene_set` with THAT EXACT id and the subject\'s '
  + 'complete new description — the entry is replaced outright. Only use a new id '
  + 'for a subject that is not listed yet. Two entries for the same subject is a '
  + 'mistake: it leaves the scene contradicting itself with no way to tell which '
  + 'line is current.'

const CONTEXT_INTRO =
  'This is the scene as it currently stands. It is your own standing record: '
  + 'update it with `scene_set`, drop what has left the scene with `scene_remove`, '
  + 'and call `scene_read` when you are unsure what it holds. It is shown here '
  + 'once, not on every request, so keep it current as the scene moves.\n\n'
  + ID_RULE

const EMPTY_INTRO =
  'The scene is empty. Record its subjects with `scene_set` as they are '
  + 'established — who is present, where this is, what is in play — drop them '
  + 'with `scene_remove` when they leave, and call `scene_read` to read it back. '
  + 'It is shown here once, not on every request.\n\n'
  + 'Give each subject a short stable id you can remember (`mira`, `pier`, '
  + '`lantern`). To change that subject later, call `scene_set` with the SAME id '
  + 'and its complete new description, which replaces the entry outright. A '
  + 'second id for a subject already on record is a mistake: it leaves the scene '
  + 'contradicting itself with no way to tell which line is current.'

const REPLACEMENT_INTRO =
  'The scene has been written over. This replaces the scene described earlier '
  + 'in this conversation.'

/**
 * Render the scene as the context message a session logs into its conversation.
 *
 * Injected once rather than re-snapshotted per change: a superseded context
 * message cannot be retracted from the surface, so republishing on every edit
 * would grow the history without bound. The model's own `scene_set` and
 * `scene_remove` calls are already in the conversation and are what keeps it
 * current between injections.
 * @param entries - the folded scene, in projection order.
 * @param replacing - whether this block writes over a scene an earlier block described.
 * @returns the framed block, ready to be one message's whole text content.
 */
export function renderSceneContext(entries: readonly SceneEntry[], replacing: boolean): string {
  const intro = entries.length === 0 ? EMPTY_INTRO : CONTEXT_INTRO
  const head = replacing ? `${REPLACEMENT_INTRO}\n\n${intro}` : intro
  const scene = renderScene(entries)
  return frameSystemReminder(scene.length === 0 ? head : `${head}\n\n${scene}`)
}
