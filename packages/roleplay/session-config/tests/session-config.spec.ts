/**
 * What a session's selection guarantees: that the log alone reconstructs it,
 * that `set` refuses a selection nobody could resolve, and that the whole
 * value replaces rather than merges.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { CharacterId, LorebookId } from '@deepseek-ai/dsh-roleplay-character'
import { foldRoleplayConfig } from '../src/index.ts'
import type { RoleplayConfig } from '../src/types.ts'
import { cardInput, lorebook, setupConfig, type ConfigHarness } from './helpers.ts'

let harness: ConfigHarness | undefined

afterEach(async () => {
  await harness?.dispose()
  harness = undefined
})

/** A composed host whose library already holds the fixture card and lorebook. */
async function populated(): Promise<ConfigHarness> {
  harness = await setupConfig()
  await harness.ctx.characterLibrary.putCharacter(cardInput())
  await harness.ctx.characterLibrary.putLorebook(lorebook())
  return harness
}

/**
 * One whole selection built from plain ids, which is what a test reads best.
 * The Host's own record carries branded ids, so the factory brands them here
 * rather than making every call site say so.
 * @param overrides - the fields this test is about.
 * @returns the whole selection.
 */
function selection(overrides: {
  characterId?: string | null
  lorebookIds?: string[]
  rulesetEnabled?: boolean
  rulesetOverride?: string | null
} = {}): RoleplayConfig {
  return {
    characterId: overrides.characterId == null ? null : CharacterId(overrides.characterId),
    lorebookIds: (overrides.lorebookIds ?? []).map(id => LorebookId(id)),
    rulesetEnabled: overrides.rulesetEnabled ?? true,
    rulesetOverride: overrides.rulesetOverride ?? null,
  }
}

describe('roleplay selection', () => {
  it('reads back nothing before a session has chosen', async () => {
    const bench = await populated()
    const session = bench.session('s1')

    expect(bench.ctx.roleplayConfig.get(session)).toBeNull()
  })

  it('records the whole selection and reads it back', async () => {
    const bench = await populated()
    const session = bench.session('s1')
    const config = selection({
      characterId: 'mira',
      lorebookIds: ['harbour'],
      rulesetOverride: 'Stay in character.',
    })

    expect(bench.ctx.roleplayConfig.set(session, config)).toEqual(config)
    expect(bench.ctx.roleplayConfig.get(session)).toEqual(config)
  })

  it('reconstructs the selection at every point from the log alone', async () => {
    const bench = await populated()
    const session = bench.session('s1')
    bench.ctx.roleplayConfig.set(session, selection({ characterId: 'mira' }))
    const afterFirst = [...session.events]
    bench.ctx.roleplayConfig.set(session, selection({ rulesetOverride: 'Narrate.' }))

    // A later whole-value event replaces the earlier one outright: the fold
    // over the prefix still yields the choice that was current then.
    expect(foldRoleplayConfig(afterFirst)?.characterId).toBe('mira')
    expect(foldRoleplayConfig(session.events)).toEqual(selection({ rulesetOverride: 'Narrate.' }))
  })

  it('does not merge fields a later selection left out', async () => {
    const bench = await populated()
    const session = bench.session('s1')
    bench.ctx.roleplayConfig.set(session, selection({
      characterId: 'mira',
      lorebookIds: ['harbour'],
    }))
    bench.ctx.roleplayConfig.set(session, selection({ characterId: 'mira' }))

    expect(bench.ctx.roleplayConfig.get(session)?.lorebookIds).toEqual([])
  })

  it('rejects a ruleset carrying a prompt variable, at the write and not at every request', async () => {
    const bench = await populated()
    const session = bench.session('s1')

    // The ruleset is the session's WHOLE system prompt and the registry
    // interpolates strictly, so a surviving group would fail every later
    // request rather than one assembly. It has to fail at the save a person
    // can still change.
    expect(() => bench.ctx.roleplayConfig.set(session, selection({
      characterId: 'mira',
      rulesetOverride: 'Play {{char}} closely.',
    }))).toThrow(/rulesetOverride/u)
    expect(session.events).toHaveLength(0)
  })

  it('rejects an old-shape record identically through get and through the fold', async () => {
    const bench = await populated()
    const session = bench.session('s1')
    // Written by a build that predates the ruleset fields. Both read paths run
    // through the same fold, so neither can hand a caller an object whose
    // declared type lies about it.
    session.append('roleplay/config', {
      characterId: null,
      lorebookIds: [],
      instructionOverride: null,
    } as unknown as RoleplayConfig)

    expect(() => bench.ctx.roleplayConfig.get(session)).toThrow()
    expect(() => foldRoleplayConfig(session.events)).toThrow()
  })

  it('rejects a card the library cannot resolve', async () => {
    const bench = await populated()
    const session = bench.session('s1')

    expect(() => bench.ctx.roleplayConfig.set(session, selection({ characterId: 'absent' })))
      .toThrow(/no character card 'absent'/u)
    expect(session.events.some(event => event.type === 'roleplay/config')).toBe(false)
  })

  it('rejects a lorebook the library cannot resolve', async () => {
    const bench = await populated()
    const session = bench.session('s1')

    expect(() => bench.ctx.roleplayConfig.set(session, selection({ lorebookIds: ['absent'] })))
      .toThrow(/no lorebook 'absent'/u)
  })

  it('rejects a repeated lorebook, which would inject twice', async () => {
    const bench = await populated()
    const session = bench.session('s1')

    expect(() => bench.ctx.roleplayConfig
      .set(session, selection({ lorebookIds: ['harbour', 'harbour'] })))
      .toThrow(/duplicate lorebook "harbour"/u)
  })

  it('records this package own arrays, so a caller cannot mutate the log afterwards', async () => {
    const bench = await populated()
    const session = bench.session('s1')
    const lorebookIds = ['harbour']
    bench.ctx.roleplayConfig.set(session, selection({ lorebookIds }))

    lorebookIds.push('mutated')

    expect(bench.ctx.roleplayConfig.get(session)?.lorebookIds).toEqual(['harbour'])
  })
})

/**
 * Count the context blocks a selection injected, by the source kind each
 * carries. Reading the log rather than the rendered text keeps the assertion
 * about what was injected, not about the wording of an intro.
 * @param session - the session to read.
 * @returns how many character and scene blocks the log holds.
 */
function injectedBlocks(session: ReturnType<ConfigHarness['session']>): {
  character: number
  scene: number
} {
  let character = 0
  let scene = 0
  for (const event of session.events) {
    if (event.type !== 'user/message') continue
    const kind = (event.data as { source?: { kind?: string } }).source?.kind
    if (kind === 'roleplay-character') character++
    if (kind === 'roleplay-scene') scene++
  }
  return { character, scene }
}

describe('a selection that does not change the character', () => {
  it('injects nothing when only the lorebooks change', async () => {
    const bench = await populated()
    const session = bench.session('s1')
    bench.ctx.roleplayConfig.set(session, selection({ characterId: 'mira' }))
    const opening = injectedBlocks(session)

    bench.ctx.roleplayConfig.set(session, selection({
      characterId: 'mira',
      lorebookIds: ['harbour'],
    }))

    // Attaching a lorebook replaces neither the character nor the scene, so a
    // block announcing that it does would tell the model something untrue and
    // spend context saying it.
    expect(injectedBlocks(session)).toEqual(opening)
  })

  it('injects nothing when only the ruleset changes', async () => {
    const bench = await populated()
    const session = bench.session('s1')
    bench.ctx.roleplayConfig.set(session, selection({ characterId: 'mira' }))
    const opening = injectedBlocks(session)

    bench.ctx.roleplayConfig.set(session, selection({
      characterId: 'mira',
      rulesetOverride: 'Play it quiet.',
    }))

    expect(injectedBlocks(session)).toEqual(opening)
  })

  it('still records the selection it did not inject for', async () => {
    const bench = await populated()
    const session = bench.session('s1')
    bench.ctx.roleplayConfig.set(session, selection({ characterId: 'mira' }))

    const config = selection({ characterId: 'mira', lorebookIds: ['harbour'] })
    bench.ctx.roleplayConfig.set(session, config)

    // Suppressing the blocks must not suppress the event: the lorebook is
    // model-visible through the prompt row, so the log has to carry why.
    expect(foldRoleplayConfig(session.events)).toEqual(config)
  })

  it('injects a fresh pair when the character actually changes', async () => {
    const bench = await populated()
    await bench.ctx.characterLibrary.putCharacter(cardInput({
      id: CharacterId('teo'), name: 'Teo',
    }))
    const session = bench.session('s1')
    bench.ctx.roleplayConfig.set(session, selection({ characterId: 'mira' }))
    const opening = injectedBlocks(session)

    bench.ctx.roleplayConfig.set(session, selection({ characterId: 'teo' }))

    expect(injectedBlocks(session)).toEqual({
      character: opening.character + 1,
      scene: opening.scene + 1,
    })
  })
})

describe('foldRoleplayConfig', () => {
  it('ignores every event that is not a selection', async () => {
    const bench = await populated()
    const session = bench.session('s1')
    bench.ctx.roleplayConfig.set(session, selection({ characterId: 'mira' }))
    session.append('todo/write', { todos: [] })

    expect(foldRoleplayConfig(session.events)?.characterId).toBe('mira')
  })
})
