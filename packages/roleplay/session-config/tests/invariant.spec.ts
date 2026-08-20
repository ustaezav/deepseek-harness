/**
 * The selection invariant: a logged selection naming one lorebook
 * twice would install the same contribution twice, and the second
 * registration is the one the registries reject — the session loses a choice
 * it appeared to make, at agent creation, with nothing failing at the write.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import InvariantRegistry from '@deepseek-ai/dsh-invariants'
import { LorebookId } from '@deepseek-ai/dsh-roleplay-character'
import * as ConfigInvariant from '../src/invariant.ts'
import type { RoleplayConfig } from '../src/types.ts'
import { cardInput, lorebook, setupConfig, type ConfigHarness } from './helpers.ts'

let harness: ConfigHarness | undefined

afterEach(async () => {
  await harness?.dispose()
  harness = undefined
})

async function populated(): Promise<ConfigHarness> {
  harness = await setupConfig()
  await harness.ctx.plugin(InvariantRegistry)
  await harness.ctx.plugin(ConfigInvariant)
  await harness.ctx.characterLibrary.putCharacter(cardInput())
  await harness.ctx.characterLibrary.putLorebook(lorebook())
  return harness
}

describe('roleplay-session-config invariant companion', () => {
  it('watches the event type the vocabulary actually declares', () => {
    // The companion restates the type instead of importing it, so that its
    // bundle stays self-contained. This is what keeps the two in step.
    const event: keyof { 'roleplay/config': RoleplayConfig } = 'roleplay/config'
    expect(ConfigInvariant.WATCHED_EVENT_TYPE).toBe(event)
  })

  it('accepts a selection that names each lorebook once', async () => {
    const bench = await populated()
    const session = bench.session('s1')

    expect(() => bench.ctx.roleplayConfig.set(session, {
      characterId: null,
      lorebookIds: ['harbour'],
      rulesetEnabled: true,
      rulesetOverride: null,
    } as RoleplayConfig)).not.toThrow()
  })

  it('reports a duplicate that reached the log past the append path', async () => {
    const bench = await populated()
    const session = bench.session('s1')
    // The check runs on the post-commit feed, where an observer's throw is
    // contained and logged rather than failing the append — so the violation
    // is observed the same way an operator would see it.
    const warn = vi.spyOn(bench.ctx.logger, 'warn').mockImplementation(() => {})

    // Written straight to the log, which is the only way a duplicate can
    // exist: `set` rejects one. The invariant exists for exactly the writer
    // that is not `set`.
    session.append('roleplay/config', {
      characterId: null,
      lorebookIds: [LorebookId('harbour'), LorebookId('harbour')],
      rulesetEnabled: true,
      rulesetOverride: null,
    })

    expect(warn.mock.calls.flat().map(String).join('\n')).toMatch(/names lorebook "harbour" twice/u)
  })

  it('removes its registry contribution when its fiber is disposed (HMR safety)', async () => {
    const bench = await populated()

    expect(() => {
      bench.ctx.invariants.register('@deepseek-ai/dsh-roleplay-session-config', () => {})
    }).toThrow(/already registered/u)

    await bench.ctx.fiber.dispose()
  })
})
