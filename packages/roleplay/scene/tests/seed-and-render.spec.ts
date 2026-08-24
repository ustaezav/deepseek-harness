/**
 * The opening-scene seeder and the prompt renderer. Both are pure functions
 * of a log-derived value, so they are exercised directly: the property under
 * test is which events a first selection owes and what the model reads back,
 * not how a service reaches them.
 */

import { describe, expect, it } from 'vitest'
import { renderScene, renderSceneRoster, seedEvents, reseedEvents, SceneEntryId } from '../src/index.ts'
import type { SceneEntry } from '../src/types.ts'

function entry(id: string, type: string, name: string, description = ''): SceneEntry {
  return { id: SceneEntryId(id), type, name, description }
}

const OPENING = [
  entry('mira', 'character', 'Mira', 'At the rail, watching the harbour.'),
  entry('harbour', 'location', 'Kelmarrow harbour', 'Fog, low tide, one lit lantern.'),
]

describe('seedEvents', () => {
  it('seeds every opening entry on a first selection into an empty scene', () => {
    expect(seedEvents(OPENING, [], 0)).toEqual([
      { entry: OPENING[0] },
      { entry: OPENING[1] },
    ])
  })

  it('seeds nothing on a second selection, so switching cards never overwrites a scene', () => {
    expect(seedEvents(OPENING, [], 1)).toEqual([])
  })

  it('seeds nothing when the session already has a scene', () => {
    expect(seedEvents(OPENING, [entry('x', 'prop', 'Lantern')], 0)).toEqual([])
  })

  it('seeds nothing for a card that carries no opening scene', () => {
    expect(seedEvents([], [], 0)).toEqual([])
  })

  it('reads the same answer after a restart, because both inputs come from the log', () => {
    // A restart loses every in-memory flag; replaying the same log leaves the
    // prior-selection count and the folded scene exactly where they were.
    const afterFirstSelection = seedEvents(OPENING, OPENING, 1)
    expect(afterFirstSelection).toEqual([])
  })

  it('copies each entry, so a later mutation of the card cannot reach the log', () => {
    const card = [entry('mira', 'character', 'Mira', 'Original.')]
    const seeded = seedEvents(card, [], 0)
    card[0]!.description = 'Mutated.'
    expect(seeded[0]?.entry.description).toBe('Original.')
  })
})

describe('reseedEvents', () => {
  it('writes the opening scene unconditionally', () => {
    expect(reseedEvents(OPENING).map(data => data.entry.id)).toEqual(['mira', 'harbour'])
  })
})

describe('renderScene', () => {
  it('contributes nothing for an empty scene', () => {
    expect(renderScene([])).toBe('')
  })

  it('groups consecutive entries under their shared type', () => {
    expect(renderScene([
      entry('mira', 'character', 'Mira', 'At the rail.'),
      entry('teo', 'character', 'Teo', 'Coiling rope.'),
      entry('harbour', 'location', 'Kelmarrow harbour', 'Fog and low tide.'),
    ])).toBe([
      'Current scene:',
      '',
      'character:',
      '- [mira] Mira: At the rail.',
      '- [teo] Teo: Coiling rope.',
      '',
      'location:',
      '- [harbour] Kelmarrow harbour: Fog and low tide.',
    ].join('\n'))
  })

  it('leads every line with the id scene_set needs to update that entry', () => {
    // Without the id on the line, a model told to "reuse the id" has no way to
    // learn it, invents a fresh one, and adds a duplicate entry for a subject
    // already on record instead of replacing it.
    const rendered = renderScene([entry('mira', 'character', 'Mira', 'At the rail.')])

    expect(rendered).toContain('[mira]')
  })
})

describe('renderSceneRoster', () => {
  it('names an empty scene rather than rendering nothing, because the ruleset points here', () => {
    expect(renderSceneRoster([])).toBe('Nothing is on record in the scene yet.')
  })

  it('lists every subject by id and name, grouped by type', () => {
    expect(renderSceneRoster([
      entry('mira', 'character', 'Mira', 'At the rail.'),
      entry('teo', 'character', 'Teo', 'Coiling rope.'),
      entry('harbour', 'location', 'Kelmarrow harbour', 'Fog and low tide.'),
    ])).toBe([
      'On record in the scene, by id:',
      'character: [mira] Mira, [teo] Teo',
      'location: [harbour] Kelmarrow harbour',
      'These are the ids `scene_set` updates; `scene_read` gives what each one currently says.',
    ].join('\n'))
  })

  it('carries no descriptions, which is what makes it affordable on every request', () => {
    // The roster stands in the system prompt, so it is re-sent with each
    // request. Carrying descriptions would re-spend the whole scene's tokens
    // every turn and invalidate the prompt prefix on each description edit —
    // the cost that took the full block out of the prompt to begin with.
    const rendered = renderSceneRoster([entry('mira', 'character', 'Mira', 'At the rail, watching.')])

    expect(rendered).toContain('[mira] Mira')
    expect(rendered).not.toContain('At the rail, watching.')
  })
})
