/**
 * Opening-scene seeding on the selection append path: which `scene/set`
 * events a first card choice writes, and the three cases that must write
 * none. Every assertion reads the session log, because the log is what the
 * seeder's own first-selection test reads and what a restart replays.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { CharacterId } from '@deepseek-ai/dsh-roleplay-character'
import { SceneEntryId, foldScene } from '@deepseek-ai/dsh-roleplay-scene'
import type { SceneEntry } from '@deepseek-ai/dsh-roleplay-scene'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type { RoleplayConfig } from '../src/index.ts'
import { cardInput, setupConfig, type ConfigHarness } from './helpers.ts'

const benches: ConfigHarness[] = []

afterEach(async () => {
  await Promise.all(benches.splice(0).map(bench => bench.dispose()))
})

function entry(id: string, type: string, name: string, description = ''): SceneEntry {
  return { id: SceneEntryId(id), type, name, description }
}

const OPENING = [
  entry('mira', 'character', 'Mira', 'At the rail.'),
  entry('harbour', 'location', 'Kelmarrow harbour', 'Fog and low tide.'),
]

function selection(characterId: string | null): RoleplayConfig {
  return {
    characterId: characterId === null ? null : CharacterId(characterId),
    lorebookIds: [],
    rulesetEnabled: true,
    rulesetOverride: null,
  }
}

/** A host whose library holds one card with an opening scene and one without. */
async function bench(): Promise<ConfigHarness> {
  const harness = await setupConfig()
  benches.push(harness)
  await harness.ctx.characterLibrary.putCharacter(cardInput({ initialScene: OPENING }))
  await harness.ctx.characterLibrary.putCharacter(cardInput({
    id: CharacterId('teo'), name: 'Teo', initialScene: [],
  }))
  return harness
}

function sceneEvents(session: Session): SessionEvent[] {
  return session.events.filter(event => event.type === 'scene/set' || event.type === 'scene/remove')
}

describe('seeding on a first selection', () => {
  it('writes the card\'s opening scene as real scene/set events', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'))
    expect(sceneEvents(session)).toHaveLength(2)
    expect(foldScene(session.events)).toEqual([OPENING[0], OPENING[1]])
  })

  it('records the selection before the scene, so a reader sees the cause first', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'))
    const kinds = session.events.map(event => event.type)
    expect(kinds.indexOf('roleplay/config')).toBeLessThan(kinds.indexOf('scene/set'))
  })

  it('seeds nothing for a card that carries no opening scene', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('teo'))
    expect(sceneEvents(session)).toHaveLength(0)
  })

  it('seeds nothing when the selection names no card', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection(null))
    expect(sceneEvents(session)).toHaveLength(0)
  })
})

describe('seeding is once per session', () => {
  it('leaves the scene untouched when a later selection switches cards', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('teo'))
    harness.ctx.roleplayConfig.set(session, selection('mira'))
    expect(sceneEvents(session)).toHaveLength(0)
  })

  it('leaves a scene the model built untouched when the same card is re-selected', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'))
    session.append('scene/set', { entry: entry('teo', 'character', 'Teo', 'Coiling rope.') })
    harness.ctx.roleplayConfig.set(session, selection('mira'))
    expect(foldScene(session.events).map(row => row.id)).toEqual(['mira', 'teo', 'harbour'])
  })

  it('does not re-seed after a restart between the two selections', async () => {
    // The first selection happens on one live session object; the second on a
    // fresh one restored from the same durable log, which is exactly what a
    // process restart leaves behind. A seeder keyed on memory would fire twice.
    const first = await bench()
    const session = first.session('s1')
    first.ctx.roleplayConfig.set(session, selection('mira'))
    const log = [...session.events]

    const second = await bench()
    const restored = second.session('s1')
    // Surface-eligible events carry their marker across the replay; the log
    // holds the injected card and scene blocks as well as the scene events.
    for (const event of log) {
      if (event.type === 'user/message') {
        restored.append(event.type, event.data, { surfaceOp: 'append' })
        continue
      }
      restored.append(event.type, event.data)
    }
    const before = sceneEvents(restored).length
    second.ctx.roleplayConfig.set(restored, selection('mira'))
    expect(sceneEvents(restored)).toHaveLength(before)
  })
})

describe('reseedScene', () => {
  it('writes the card\'s opening scene over the live one', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'))
    session.append('scene/set', { entry: entry('mira', 'character', 'Mira', 'Drifted far from the card.') })
    const written = harness.ctx.roleplayConfig.reseedScene(session)
    expect(written).toEqual(OPENING)
    expect(foldScene(session.events).find(row => row.id === 'mira')?.description).toBe('At the rail.')
  })

  it('leaves an entry the card does not name standing', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'))
    session.append('scene/set', { entry: entry('lantern', 'prop', 'Lantern', 'Lit.') })
    harness.ctx.roleplayConfig.reseedScene(session)
    expect(foldScene(session.events).find(row => row.id === 'lantern')).toBeDefined()
  })

  it('refuses when the session plays no card', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    expect(() => harness.ctx.roleplayConfig.reseedScene(session)).toThrow(/plays no character card/)
  })
})

describe('openingScene', () => {
  it('serves the selected card\'s opening entries', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'))
    expect(harness.ctx.roleplayConfig.openingScene(session)).toEqual(OPENING)
  })

  it('serves nothing when the session plays no card, so no surface offers a re-seed', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    expect(harness.ctx.roleplayConfig.openingScene(session)).toEqual([])
  })
})


describe('the injected scene block', () => {
  it('lists every seeded entry with the id scene_set needs to update it', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'))

    const block = session.events
      .filter(event => event.type === 'user/message')
      .flatMap(event => event.data.content)
      .filter(content => content.type === 'text')
      .map(content => content.text)
      .join('\n')

    // A block that named subjects without their ids left the model inventing a
    // fresh id for a subject already on record, adding a second entry instead
    // of replacing the one it meant to change.
    for (const id of OPENING.map(entry => entry.id)) {
      expect(block).toContain(`[${id}]`)
    }
  })
})

describe('card macros in an opening scene', () => {
  it('expands them, so no reader or model ever sees a raw macro in the scene', async () => {
    const harness = await bench()
    await harness.ctx.characterLibrary.putCharacter(cardInput({
      id: CharacterId('macro'),
      name: 'Mira',
      initialScene: [entry('m', 'character', '{{char}}', 'Watching {{user}} from the rail.')],
    }))
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('macro'))

    expect(foldScene(session.events)).toEqual([
      { id: SceneEntryId('m'), type: 'character', name: 'Mira', description: 'Watching Ren from the rail.' },
    ])
  })

  it('refuses a card whose opening scene carries a group nothing can resolve', async () => {
    const harness = await bench()
    await harness.ctx.characterLibrary.putCharacter(cardInput({
      id: CharacterId('broken'),
      initialScene: [entry('m', 'character', 'Mira', 'Beside {{persona}}.')],
    }))
    const session = harness.session('s1')

    // Loud at the selection a person can still change, rather than at every
    // later assembly of a session whose log already holds the entry.
    expect(() => harness.ctx.roleplayConfig.set(session, selection('broken')))
      .toThrow(/unresolvable "\{\{" group/)
    expect(foldScene(session.events)).toEqual([])
  })
})
