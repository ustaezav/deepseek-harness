/**
 * Recording an opening a person chose instead of the card's own. Every
 * assertion reads the session log, because the log is what the model is given
 * as history and what a restart replays — and because the whole point of the
 * four rejections is that a refused opening leaves that log untouched.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { CharacterId } from '@deepseek-ai/dsh-roleplay-character'
import type { SessionOpening } from '@deepseek-ai/dsh-roleplay-character'
import { SceneEntryId } from '@deepseek-ai/dsh-roleplay-scene'
import { createAssistantMessage } from '@deepseek-ai/dsh-llm'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type { RoleplayConfig } from '../src/index.ts'
import { cardInput, setupConfig, type ConfigHarness } from './helpers.ts'

const benches: ConfigHarness[] = []

afterEach(async () => {
  await Promise.all(benches.splice(0).map(bench => bench.dispose()))
})

function selection(characterId: string | null): RoleplayConfig {
  return {
    characterId: characterId === null ? null : CharacterId(characterId),
    lorebookIds: [],
    rulesetEnabled: true,
    rulesetOverride: null,
  }
}

/**
 * A host whose library holds a card that greets and seeds a scene, a second
 * card, and a third whose `first_mes` is blank.
 */
async function bench(): Promise<ConfigHarness> {
  const harness = await setupConfig()
  benches.push(harness)
  await harness.ctx.characterLibrary.putCharacter(cardInput({
    first_mes: 'You are late.',
    initialScene: [{
      id: SceneEntryId('pier'), type: 'location', name: 'The pier', description: 'Card-authored.',
    }],
  }))
  await harness.ctx.characterLibrary.putCharacter(cardInput({ id: CharacterId('teo'), name: 'Teo' }))
  await harness.ctx.characterLibrary.putCharacter(cardInput({
    id: CharacterId('silent'), name: 'Silent', first_mes: '   ', initialScene: [],
  }))
  return harness
}

function opening(overrides: Partial<SessionOpening> = {}): SessionOpening {
  return {
    characterId: CharacterId('mira'),
    greeting: 'A week is a long time.',
    scene: [{
      id: SceneEntryId('room'), type: 'location', name: 'The back room', description: 'Composed.',
    }],
    origin: { kind: 'composed', provider: 'deepseek', model: 'deepseek-chat' },
    ...overrides,
  }
}

const types = (session: Session): string[] => session.events.map(event => event.type)

function greeting(session: Session): SessionEvent<'assistant/message'> | undefined {
  return session.events.find(
    (candidate): candidate is SessionEvent<'assistant/message'> => candidate.type === 'assistant/message',
  )
}

function greetingText(session: Session): string | undefined {
  const block = greeting(session)?.data.message.content[0]
  return block?.type === 'text' ? block.text : undefined
}

function sceneEntries(session: Session): { id: string; description: string }[] {
  return session.events
    .filter((candidate): candidate is SessionEvent<'scene/set'> => candidate.type === 'scene/set')
    .map(candidate => ({ id: String(candidate.data.entry.id), description: candidate.data.entry.description }))
}

/** Open and close one turn, so the session counts as under way. */
function startTurn(session: Session): void {
  session.append('turn/start', { turn: 1 })
  session.append('step/start', { turn: 1, step: 1 })
  session.append('assistant/message', {
    turn: 1,
    step: 1,
    message: createAssistantMessage({
      content: [{ type: 'text', text: 'Already talking.' }],
      source: { provider: 'stub', model: 'stub' },
    }),
  }, { surfaceOp: 'append', sourceEventSeqs: [] })
  session.append('step/end', { turn: 1, step: 1 })
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
}

describe('a selection with no opening', () => {
  it('records exactly what it recorded before, card greeting and card scene', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'))
    expect(types(session)).toEqual([
      'roleplay/config',
      'scene/set',
      'user/message',
      'user/message',
      'turn/start', 'step/start', 'assistant/message', 'step/end', 'turn/end',
    ])
    expect(greetingText(session)).toBe('You are late.')
    expect(sceneEntries(session)).toEqual([{ id: 'pier', description: 'Card-authored.' }])
    expect(greeting(session)?.data.message.source)
      .toEqual({ kind: 'model', provider: 'roleplay', model: 'character-card' })
  })
})

describe('a selection with a supplied opening', () => {
  it('speaks the supplied greeting and seeds the supplied scene', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'), opening())
    expect(greetingText(session)).toBe('A week is a long time.')
    expect(sceneEntries(session)).toEqual([{ id: 'room', description: 'Composed.' }])
  })

  it('replaces the card\'s own opening rather than merging with it', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'), opening())
    const log = JSON.stringify(session.events)
    expect(log).not.toContain('You are late.')
    expect(log).not.toContain('Card-authored.')
    expect(log).not.toContain('pier')
  })

  it('records a composed greeting under the route that produced it', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'), opening())
    expect(greeting(session)?.data.message.source)
      .toEqual({ kind: 'model', provider: 'deepseek', model: 'deepseek-chat' })
  })

  it('records a card opening under the card constants, because an author wrote it', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'), opening({ origin: { kind: 'card' } }))
    expect(greeting(session)?.data.message.source)
      .toEqual({ kind: 'model', provider: 'roleplay', model: 'character-card' })
  })

  it('records an alternate opening under the card constants too', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'), opening({ origin: { kind: 'alternate', index: 1 } }))
    expect(greeting(session)?.data.message.source)
      .toEqual({ kind: 'model', provider: 'roleplay', model: 'character-card' })
  })

  it('expands the card macros in the supplied text', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'), opening({
      greeting: '{{char}} does not look at {{user}}.',
    }))
    expect(greetingText(session)).toBe('Mira does not look at Ren.')
  })

  it('speaks no turn when the supplied greeting is only whitespace, but still seeds its scene', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'), opening({ greeting: '   ' }))
    expect(types(session)).not.toContain('turn/start')
    expect(sceneEntries(session)).toEqual([{ id: 'room', description: 'Composed.' }])
  })
})

describe('an opening this selection cannot record', () => {
  it('rejects one composed for another character, naming both ids, writing nothing', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    expect(() => harness.ctx.roleplayConfig.set(session, selection('teo'), opening()))
      .toThrow(/composed for character 'mira' but the selection records 'teo'/u)
    expect(session.events).toEqual([])
  })

  it('rejects one on a selection that keeps the same character, writing nothing', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'))
    const before = session.events.length
    expect(() => harness.ctx.roleplayConfig.set(session, selection('mira'), opening()))
      .toThrow(/only a change of character opens anything/u)
    expect(session.events).toHaveLength(before)
  })

  it('rejects one on a session already under way, writing nothing', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    startTurn(session)
    const before = session.events.length
    expect(() => harness.ctx.roleplayConfig.set(session, selection('mira'), opening()))
      .toThrow(/this session is already under way/u)
    expect(session.events).toHaveLength(before)
  })

  it('rejects one after an earlier character selection, reached with no turn in the log', async () => {
    // The blank-`first_mes` card selects without appending a turn, so this
    // reaches the prior-selection rejection rather than the under-way one.
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('silent'))
    expect(types(session)).not.toContain('turn/start')
    const before = session.events.length
    expect(() => harness.ctx.roleplayConfig.set(session, selection('mira'), opening()))
      .toThrow(/already selected a character earlier/u)
    expect(session.events).toHaveLength(before)
  })

  it('rejects a greeting carrying an unresolvable macro group, writing nothing', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    expect(() => harness.ctx.roleplayConfig.set(session, selection('mira'), opening({
      greeting: 'Hello {{captain}}.',
    }))).toThrow(/greeting carries an unresolvable "\{\{" group/u)
    expect(session.events).toEqual([])
  })

  it('rejects a scene entry carrying an unresolvable macro group, writing nothing', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    expect(() => harness.ctx.roleplayConfig.set(session, selection('mira'), opening({
      scene: [{
        id: SceneEntryId('room'), type: 'location', name: 'The back room', description: 'Near {{harbour}}.',
      }],
    }))).toThrow(/scene entry 'room' has a `description` carrying an unresolvable "\{\{" group/u)
    expect(session.events).toEqual([])
  })
})
