/**
 * The library's key/id invariant: a record written under a key other than its
 * own `id` is listed but unreachable, and nothing throws on its own to say so.
 */

import { rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import InvariantRegistry from '@deepseek-ai/dsh-invariants'
import * as CharacterInvariant from '../src/invariant.ts'
import { roleplayDomainSpec } from '../src/spec.ts'
import { cardInput, setupLibrary } from './helpers.ts'
import type { LibraryHarness } from './helpers.ts'

const harnesses: LibraryHarness[] = []

afterEach(async () => {
  const roots = harnesses.map(harness => harness.root)
  await Promise.all(harnesses.splice(0).map(harness => harness.dispose()))
  await Promise.all(roots.map(root => rm(root, { recursive: true, force: true })))
})

async function library(): Promise<LibraryHarness> {
  const harness = await setupLibrary()
  harnesses.push(harness)
  return harness
}

describe('roleplay-character invariant companion', () => {
  it('watches the domain the spec actually declares', () => {
    // The companion restates the name instead of importing the spec, so that
    // its bundle stays self-contained. This is what keeps the two in step.
    expect(CharacterInvariant.WATCHED_DOMAIN).toBe(roleplayDomainSpec.name)
  })

  it('accepts a record stored under its own id', async () => {
    const harness = await library()
    await harness.ctx.plugin(InvariantRegistry)
    await harness.ctx.plugin(CharacterInvariant)
    await expect(harness.ctx.characterLibrary.putCharacter(cardInput())).resolves.toBeDefined()
  })

  it('removes its registry contribution when its fiber is disposed (HMR safety)', async () => {
    const harness = await library()
    await harness.ctx.plugin(InvariantRegistry)
    const fiber = await harness.ctx.plugin(CharacterInvariant)

    expect(() => {
      harness.ctx.invariants.register('@deepseek-ai/dsh-roleplay-character', () => {})
    }).toThrow(/already registered/u)

    await fiber.dispose()
    await expect(harness.ctx.plugin(CharacterInvariant).await()).resolves.toBeDefined()
  })
})
