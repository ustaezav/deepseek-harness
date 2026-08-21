/**
 * The companion asserts the one relationship this package owns in durable
 * data: a stored `card-edit` record names a real change. One whose `before`
 * equals its `after` is not reversible by hand, which is the only reason the
 * record exists.
 */

import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { DomainChanged } from '@deepseek-ai/dsh-storage-domain'
import { apply, name, WATCHED_DOMAIN, WATCHED_TABLE } from '../src/invariant.ts'

/** Compose the companion over a stub registry and capture what it reports. */
async function bench() {
  const ctx = new Context()
  const failures: string[] = []
  const register = vi.fn((_pkg: string, install: (c: Context, fail: (m: string) => void) => void) => {
    install(ctx, (message: string) => { failures.push(message) })
    return () => {}
  })
  ctx.provide('invariants', { register })
  await apply(ctx)
  return { ctx, failures }
}

function change(overrides: Partial<DomainChanged> = {}): DomainChanged {
  return {
    domain: WATCHED_DOMAIN,
    table: WATCHED_TABLE,
    key: 'card-edit:mira:personality:abc',
    operation: 'put',
    value: { kind: 'card-edit', field: 'personality', before: 'same', after: 'same' },
    ...overrides,
  } as DomainChanged
}

describe('roleplay-memory-extract invariant companion', () => {
  it('names itself for the registry', () => {
    expect(name).toBe('roleplay-memory-extract-invariant')
  })

  it('reports a card-edit record whose before equals its after', async () => {
    const { ctx, failures } = await bench()
    ctx.emit('domain/changed', change())
    expect(failures).toHaveLength(1)
    expect(failures[0]).toMatch(/records field "personality" with an identical before and after/u)
  })

  it('accepts a card-edit record that names a real change', async () => {
    const { ctx, failures } = await bench()
    ctx.emit('domain/changed', change({
      value: { kind: 'card-edit', field: 'personality', before: 'Terse.', after: 'Guarded.' },
    }))
    expect(failures).toEqual([])
  })

  it('ignores a free-text memory, which carries no before or after', async () => {
    const { ctx, failures } = await bench()
    ctx.emit('domain/changed', change({
      value: { kind: 'summary', title: 'A', content: 'B' },
    }))
    expect(failures).toEqual([])
  })

  it('ignores another domain, another table, and a delete', async () => {
    const { ctx, failures } = await bench()
    ctx.emit('domain/changed', change({ domain: 'other' }))
    ctx.emit('domain/changed', change({ table: 'characters' }))
    ctx.emit('domain/changed', change({ operation: 'deleted' }))
    expect(failures).toEqual([])
  })
})
