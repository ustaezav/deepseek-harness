/**
 * The opening greeting on the selection append path: the turn a first card
 * choice speaks, and the cases that must speak none. Every assertion reads
 * the session log, because the log is what the seeder's own conditions read,
 * what the model is given as history, and what a restart replays.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { CharacterId } from '@deepseek-ai/dsh-roleplay-character'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import { greetingTurn } from '../src/greeting.ts'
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

/** A host whose library holds one card that greets and one that does not. */
async function bench(): Promise<ConfigHarness> {
  const harness = await setupConfig()
  benches.push(harness)
  await harness.ctx.characterLibrary.putCharacter(cardInput({
    first_mes: '{{char}} looks up as {{user}} steps onto the pier.',
  }))
  await harness.ctx.characterLibrary.putCharacter(cardInput({
    id: CharacterId('teo'), name: 'Teo', first_mes: '   ',
  }))
  return harness
}

const types = (session: Session): string[] => session.events.map(event => event.type)

function greetingText(session: Session): string | undefined {
  const event = session.events.find(
    (candidate): candidate is SessionEvent<'assistant/message'> => candidate.type === 'assistant/message',
  )
  const block = event?.data.message.content[0]
  return block?.type === 'text' ? block.text : undefined
}

describe('greeting on a first selection', () => {
  it('speaks the card\'s opening message as a real assistant turn', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'))
    // The card and the scene enter the conversation before the greeting, so
    // the model reads who it is and where it stands before it hears itself
    // speak. The greeting is a real turn it can read back as its own: the
    // reply to the user's first line continues an exchange with an opening.
    expect(types(session)).toEqual([
      'roleplay/config',
      'user/message',
      'user/message',
      'turn/start', 'step/start', 'assistant/message', 'step/end', 'turn/end',
    ])
  })

  it('expands the card macros, so no greeting reaches a reader with {{user}} still in it', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'))
    expect(greetingText(session)).toBe('Mira looks up as Ren steps onto the pier.')
  })

  it('numbers the greeting turn 1, so the first real turn follows it', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'))
    const start = session.events.find(event => event.type === 'turn/start')
    expect(start?.data).toEqual({ turn: 1 })
  })

  it('speaks nothing for a card whose opening message is only whitespace', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('teo'))
    // The card and scene blocks still enter; only the greeting turn is absent.
    expect(types(session)).toEqual(['roleplay/config', 'user/message', 'user/message'])
  })

  it('speaks nothing when the selection clears the card', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection(null))
    expect(types(session)).toEqual(['roleplay/config'])
  })

  it('speaks once per session, so switching cards does not greet again', async () => {
    const harness = await bench()
    const session = harness.session('s1')
    harness.ctx.roleplayConfig.set(session, selection('mira'))
    harness.ctx.roleplayConfig.set(session, selection('teo'))
    harness.ctx.roleplayConfig.set(session, selection('mira'))
    expect(types(session).filter(type => type === 'turn/start')).toHaveLength(1)
  })
})

describe('greetingTurn', () => {
  const card = (first_mes: string) => ({ ...cardInput({ first_mes }), createdAt: 0, updatedAt: 0 })

  it('refuses a log that already holds a turn, so a greeting never interrupts a conversation', () => {
    const opened = [{ type: 'turn/start' }] as unknown as SessionEvent[]
    expect(greetingTurn(card('Hello.'), opened, 0, 'Ren')).toBeNull()
  })

  it('refuses a session that already selected a card', () => {
    expect(greetingTurn(card('Hello.'), [], 1, 'Ren')).toBeNull()
  })

  it('leaves a macro nothing supplies alone rather than shipping a hole', () => {
    expect(greetingTurn(card('Hi {{persona}}.'), [], 0, 'Ren')?.text).toBe('Hi {{persona}}.')
  })
})
