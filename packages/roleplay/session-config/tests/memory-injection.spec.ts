/**
 * What a character block carries when its card owns memories, and what the
 * session log holds when it cannot carry them.
 *
 * The ceiling and macro tests assert the log is UNTOUCHED rather than only
 * that `set` threw: `commit` is synchronous and irreversible, and a failure
 * between two appends would leave a durable selection with no scene and no
 * greeting — and a card-selection count that suppresses the greeting for the
 * rest of that session's life.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { CharacterId, MemoryId } from '@deepseek-ai/dsh-roleplay-character'
import type { CharacterMemoryInput } from '@deepseek-ai/dsh-roleplay-character'
import type { RoleplayConfig } from '../src/types.ts'
import type { Config } from '../src/index.ts'
import { cardInput, setupConfig, type ConfigHarness } from './helpers.ts'

let harness: ConfigHarness | undefined

afterEach(async () => {
  await harness?.dispose()
  harness = undefined
})

/** A composed host whose library already holds the fixture card. */
async function bench(config: Partial<Config> = {}): Promise<ConfigHarness> {
  harness = await setupConfig(config)
  await harness.ctx.characterLibrary.putCharacter(cardInput())
  return harness
}

function selection(characterId: string | null = 'mira'): RoleplayConfig {
  return {
    characterId: characterId === null ? null : CharacterId(characterId),
    lorebookIds: [],
    rulesetEnabled: true,
    rulesetOverride: null,
  }
}

function memory(overrides: Partial<Record<string, unknown>> = {}): CharacterMemoryInput {
  return {
    id: MemoryId('m1'),
    characterId: CharacterId('mira'),
    kind: 'summary',
    title: 'The night at the harbour',
    content: 'They waited out the storm together.',
    ...overrides,
  }
}

/** Every text a session's card-context message carries. */
function blockOf(session: { events: readonly { type: string; data: unknown }[] }): string {
  return session.events
    .filter((event): event is { type: 'user/message'; data: { source?: { kind?: string }; content: { type: string; text?: string }[] } } =>
      event.type === 'user/message')
    .filter(event => event.data.source?.kind === 'roleplay-character')
    .flatMap(event => event.data.content)
    .filter(content => content.type === 'text')
    .map(content => content.text ?? '')
    .join('\n')
}

describe('memories in the character block', () => {
  it('renders a card with no memories exactly as a card with none ever could', async () => {
    const first = await bench()
    const s1 = first.session('s1')
    first.ctx.roleplayConfig.set(s1, selection())
    const withoutTable = blockOf(s1)

    await first.ctx.characterLibrary.putMemory(memory())
    await first.ctx.characterLibrary.deleteMemory(MemoryId('m1'))
    const s2 = first.session('s2')
    first.ctx.roleplayConfig.set(s2, selection())

    expect(blockOf(s2)).toBe(withoutTable)
  })

  it('carries every injectable kind, grouped and in the fixed order', async () => {
    const b = await bench()
    await b.ctx.characterLibrary.putMemory(memory({ id: MemoryId('c'), kind: 'achievement', title: 'Trust', content: 'Earned it.' }))
    await b.ctx.characterLibrary.putMemory(memory({ id: MemoryId('b'), kind: 'promise', title: 'Pendant', content: 'Returned it.' }))
    await b.ctx.characterLibrary.putMemory(memory({ id: MemoryId('a'), title: 'Harbour', content: 'Waited it out.' }))
    const session = b.session('s1')
    b.ctx.roleplayConfig.set(session, selection())

    const block = blockOf(session)
    expect(block.indexOf('Summary — Harbour'))
      .toBeLessThan(block.indexOf('Promise kept — Pendant'))
    expect(block.indexOf('Promise kept — Pendant'))
      .toBeLessThan(block.indexOf('Achievement — Trust'))
  })

  it('never carries a card-edit audit record', async () => {
    const b = await bench()
    await b.ctx.characterLibrary.putMemory(memory())
    await b.ctx.characterLibrary.putMemory({
      id: MemoryId('audit'),
      characterId: CharacterId('mira'),
      kind: 'card-edit',
      field: 'personality',
      before: 'Terse, dry.',
      after: 'Guarded with strangers.',
    })
    const session = b.session('s1')
    b.ctx.roleplayConfig.set(session, selection())

    const block = blockOf(session)
    expect(block).toContain('The night at the harbour')
    expect(block).not.toContain('Guarded with strangers.')
  })

  it('carries only the selected character own memories', async () => {
    const b = await bench()
    await b.ctx.characterLibrary.putCharacter(cardInput({ id: CharacterId('aldo'), name: 'Aldo' }))
    await b.ctx.characterLibrary.putMemory(memory())
    await b.ctx.characterLibrary.putMemory(memory({
      id: MemoryId('other'),
      characterId: CharacterId('aldo'),
      title: 'A different life',
    }))
    const session = b.session('s1')
    b.ctx.roleplayConfig.set(session, selection())

    expect(blockOf(session)).not.toContain('A different life')
  })

  it('expands the card macros in memory text', async () => {
    const b = await bench()
    await b.ctx.characterLibrary.putMemory(memory({
      title: '{{char}} and {{user}}',
      content: '{{ user }} owes {{ char }} a favour.',
    }))
    const session = b.session('s1')
    b.ctx.roleplayConfig.set(session, selection())

    const block = blockOf(session)
    expect(block).toContain('Mira and Ren')
    expect(block).toContain('Ren owes Mira a favour.')
    expect(block).not.toContain('{{')
  })

  it('freezes the block, so a later library edit does not rewrite what the session established', async () => {
    const b = await bench()
    await b.ctx.characterLibrary.putMemory(memory())
    const session = b.session('s1')
    b.ctx.roleplayConfig.set(session, selection())
    const logged = blockOf(session)

    await b.ctx.characterLibrary.putMemory(memory({ title: 'Renamed entirely' }))
    expect(blockOf(session)).toBe(logged)
    expect(blockOf(session)).not.toContain('Renamed entirely')
  })
})

describe('a memory the session cannot render', () => {
  it('fails the whole selection on maxInjectedMemories, leaving the log untouched', async () => {
    const b = await bench({ maxInjectedMemories: 1 })
    await b.ctx.characterLibrary.putMemory(memory({ id: MemoryId('a') }))
    await b.ctx.characterLibrary.putMemory(memory({ id: MemoryId('b') }))
    const session = b.session('s1')

    expect(() => b.ctx.roleplayConfig.set(session, selection()))
      .toThrow(/maxInjectedMemories is 1 but character card 'mira' owns 2 injectable memories/u)
    expect(session.events).toEqual([])
  })

  it('fails the whole selection on maxInjectedChars, leaving the log untouched', async () => {
    const b = await bench({ maxInjectedChars: 10 })
    await b.ctx.characterLibrary.putMemory(memory())
    const session = b.session('s1')

    expect(() => b.ctx.roleplayConfig.set(session, selection()))
      .toThrow(/maxInjectedChars is 10 but character card 'mira' owns \d+ characters of memory text/u)
    expect(session.events).toEqual([])
  })

  it('points the user at the surface that can fix it', async () => {
    const b = await bench({ maxInjectedMemories: 1 })
    await b.ctx.characterLibrary.putMemory(memory({ id: MemoryId('a') }))
    await b.ctx.characterLibrary.putMemory(memory({ id: MemoryId('b') }))

    expect(() => b.ctx.roleplayConfig.set(b.session('s1'), selection()))
      .toThrow(/delete some in the character library/u)
  })

  it('selects successfully once enough memories are deleted', async () => {
    const b = await bench({ maxInjectedMemories: 1 })
    await b.ctx.characterLibrary.putMemory(memory({ id: MemoryId('a') }))
    await b.ctx.characterLibrary.putMemory(memory({ id: MemoryId('b') }))
    expect(() => b.ctx.roleplayConfig.set(b.session('s1'), selection())).toThrow()

    await b.ctx.characterLibrary.deleteMemory(MemoryId('b'))
    const session = b.session('s2')
    b.ctx.roleplayConfig.set(session, selection())
    expect(blockOf(session)).toContain('The night at the harbour')
  })

  it('does not count a card-edit record against the ceiling', async () => {
    const b = await bench({ maxInjectedMemories: 1 })
    await b.ctx.characterLibrary.putMemory(memory())
    await b.ctx.characterLibrary.putMemory({
      id: MemoryId('audit'),
      characterId: CharacterId('mira'),
      kind: 'card-edit',
      field: 'scenario',
      before: 'a',
      after: 'b',
    })
    const session = b.session('s1')

    b.ctx.roleplayConfig.set(session, selection())
    expect(blockOf(session)).toContain('The night at the harbour')
  })

  it('rejects a memory carrying a group nothing can resolve, leaving the log untouched', async () => {
    const b = await bench()
    await b.ctx.characterLibrary.putMemory(memory({ content: 'Beside {{persona}}.' }))
    const session = b.session('s1')

    expect(() => b.ctx.roleplayConfig.set(session, selection()))
      .toThrow(/character memory 'm1' has a `content` carrying an unresolvable "\{\{" group/u)
    expect(session.events).toEqual([])
  })

  it('rejects an unresolvable group in a memory title too', async () => {
    const b = await bench()
    await b.ctx.characterLibrary.putMemory(memory({ title: 'About {{persona}}' }))

    expect(() => b.ctx.roleplayConfig.set(b.session('s1'), selection()))
      .toThrow(/has a `title` carrying an unresolvable "\{\{" group/u)
  })
})
