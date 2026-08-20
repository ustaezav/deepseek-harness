/**
 * The node half and the invariant companion: the host-side plugin exists so
 * the package appears in the Loader, and the companion's registration rides
 * the plugin fiber.
 */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import InvariantRegistry from '@deepseek-ai/dsh-invariants'
import * as LibraryInvariant from '../src/invariant.ts'
import { apply as nodeApply } from '../src/index.ts'

describe('ui-roleplay-library node half', () => {
  it('mounts without host-side behavior', () => {
    expect(() => { nodeApply() }).not.toThrow()
  })
})

describe('ui-roleplay-library invariant companion', () => {
  it('removes its registry contribution when its fiber is disposed (HMR safety)', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(InvariantRegistry)
      const fiber = await ctx.plugin(LibraryInvariant)

      expect(() => {
        ctx.invariants.register('@deepseek-ai/dsh-client-ui-roleplay-library', () => {})
      }).toThrow(/already registered/u)

      await fiber.dispose()
      await expect(ctx.plugin(LibraryInvariant).await()).resolves.toBeDefined()
    } finally {
      await ctx.fiber.dispose()
    }
  })
})
