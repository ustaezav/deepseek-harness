/**
 * The `scene` projection unit: the fold over per-entry `scene/set` and
 * `scene/remove` events, and the rendering order its `view` imposes. The fold
 * is exercised through a real Session and the real registry rather than by
 * calling the unit's functions directly, because the property under test is
 * that a log replays to one scene — not that three functions exist.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SessionStore from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as RoleplayScene from '../src/index.ts'
import { SceneEntryId } from '../src/brand.ts'
import type { SceneEntry } from '../src/types.ts'

interface Bench {
  readonly ctx: Context
  readonly session: Session
  scene(): unknown
}

async function harness(withScene = true): Promise<Bench> {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  if (withScene) await ctx.plugin(RoleplayScene, { maxEntries: 40 })
  const session = ctx.sessions.create()
  return { ctx, session, scene: () => ctx.sessionProjections.snapshot(session).values.scene }
}

function entry(id: string, type: string, name: string, description = ''): SceneEntry {
  return { id: SceneEntryId(id), type, name, description }
}

describe('scene projection', () => {
  it('serves an empty scene before the first scene/set', async () => {
    const bench = await harness()
    expect(bench.scene()).toEqual([])
  })

  it('adds one entry per scene/set and keeps every field', async () => {
    const bench = await harness()
    bench.session.append('scene/set', { entry: entry('a', 'character', 'Mira', 'calm') })
    expect(bench.scene()).toEqual([entry('a', 'character', 'Mira', 'calm')])
  })

  it('replaces an entry whose id repeats rather than adding a second', async () => {
    const bench = await harness()
    bench.session.append('scene/set', { entry: entry('a', 'mood', 'Mira', 'calm') })
    bench.session.append('scene/set', { entry: entry('a', 'mood', 'Mira', 'furious') })
    expect(bench.scene()).toEqual([entry('a', 'mood', 'Mira', 'furious')])
  })

  it('drops an entry on scene/remove', async () => {
    const bench = await harness()
    bench.session.append('scene/set', { entry: entry('a', 'prop', 'Lantern') })
    bench.session.append('scene/set', { entry: entry('b', 'prop', 'Rope') })
    bench.session.append('scene/remove', { id: SceneEntryId('a'), type: 'prop', name: 'Lantern' })
    expect(bench.scene()).toEqual([entry('b', 'prop', 'Rope')])
  })

  it('leaves the scene unchanged when scene/remove names an unknown id', async () => {
    const bench = await harness()
    bench.session.append('scene/set', { entry: entry('a', 'prop', 'Lantern') })
    bench.session.append('scene/remove', { id: SceneEntryId('absent'), type: 'prop', name: 'Gone' })
    expect(bench.scene()).toEqual([entry('a', 'prop', 'Lantern')])
  })

  it('ignores an unrelated event', async () => {
    const bench = await harness()
    bench.session.append('scene/set', { entry: entry('a', 'prop', 'Lantern') })
    bench.session.append('turn/start', { turn: 1 })
    expect(bench.scene()).toEqual([entry('a', 'prop', 'Lantern')])
  })

  it('keeps standing state across a turn boundary', async () => {
    const bench = await harness()
    bench.session.append('scene/set', { entry: entry('a', 'location', 'Harbour') })
    bench.session.append('turn/start', { turn: 1 })
    bench.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    bench.session.append('turn/start', { turn: 2 })
    expect(bench.scene()).toEqual([entry('a', 'location', 'Harbour')])
  })

  it('renders by type, then name, then id, whatever order the log wrote', async () => {
    const bench = await harness()
    for (const written of [
      entry('z', 'outfit', 'Cloak'),
      entry('b', 'character', 'Mira'),
      entry('a', 'character', 'Mira'),
      entry('c', 'character', 'Aldo'),
    ]) bench.session.append('scene/set', { entry: written })
    expect(bench.scene()).toEqual([
      entry('c', 'character', 'Aldo'),
      entry('a', 'character', 'Mira'),
      entry('b', 'character', 'Mira'),
      entry('z', 'outfit', 'Cloak'),
    ])
  })

  it('replaying the same log in one order yields the same scene as another interleaving of independent ids', async () => {
    const first = await harness()
    const second = await harness()
    first.session.append('scene/set', { entry: entry('a', 'character', 'Mira') })
    first.session.append('scene/set', { entry: entry('b', 'location', 'Harbour') })
    second.session.append('scene/set', { entry: entry('b', 'location', 'Harbour') })
    second.session.append('scene/set', { entry: entry('a', 'character', 'Mira') })
    expect(first.scene()).toEqual(second.scene())
  })

  it('registers no scene key when the package is not composed', async () => {
    const bench = await harness(false)
    expect(bench.scene()).toBeUndefined()
  })

  it('removes the scene key when its fiber is disposed', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    const fiber = await ctx.plugin(RoleplayScene, { maxEntries: 40 })
    const session = ctx.sessions.create()
    expect(ctx.sessionProjections.snapshot(session).values.scene).toEqual([])
    await fiber.dispose()
    expect(ctx.sessionProjections.snapshot(session).values.scene).toBeUndefined()
  })
})
