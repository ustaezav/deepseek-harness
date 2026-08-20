/**
 * The node half and the invariant companion: the host-side plugin exists so
 * the package appears in the Loader, and the companion's registration rides
 * the plugin fiber.
 */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import InvariantRegistry from '@deepseek-ai/dsh-invariants'
import * as ComposeInvariant from '../src/invariant.ts'
import { apply as nodeApply } from '../src/index.ts'

describe('ui-roleplay-compose node half', () => {
  it('mounts without host-side behavior', () => {
    expect(() => { nodeApply() }).not.toThrow()
  })
})

describe('ui-roleplay-compose invariant companion', () => {
  it('removes its registry contribution when its fiber is disposed (HMR safety)', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(InvariantRegistry)
      const fiber = await ctx.plugin(ComposeInvariant)

      expect(() => {
        ctx.invariants.register('@deepseek-ai/dsh-client-ui-roleplay-compose', () => {})
      }).toThrow(/already registered/u)

      await fiber.dispose()
      await expect(ctx.plugin(ComposeInvariant).await()).resolves.toBeDefined()
    } finally {
      await ctx.fiber.dispose()
    }
  })
})
