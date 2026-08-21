/**
 * Route resolution has TWO arms where `summarizeWithLlm` has three. These tests
 * pin the precedence and the failure message, both of which a user acts on.
 */

import { describe, expect, it } from 'vitest'
import { resolveRoute } from '../src/route.ts'

describe('resolveRoute', () => {
  it('prefers the configured pair over the routed one', () => {
    expect(resolveRoute(
      { provider: 'configured', model: 'cheap' },
      { provider: 'routed', model: 'expensive' },
    )).toEqual({ provider: 'configured', model: 'cheap' })
  })

  it('falls back to the route this session last actually used', () => {
    expect(resolveRoute({}, { provider: 'routed', model: 'expensive' }))
      .toEqual({ provider: 'routed', model: 'expensive' })
  })

  it('ignores a half-set pair rather than dispatching on an empty model', () => {
    expect(resolveRoute({ provider: 'configured' }, { provider: 'routed', model: 'm' }))
      .toEqual({ provider: 'routed', model: 'm' })
  })

  it('ignores an empty-string pair, which a cordis.yml env fallback can produce', () => {
    expect(resolveRoute({ provider: '', model: '' }, { provider: 'routed', model: 'm' }))
      .toEqual({ provider: 'routed', model: 'm' })
  })

  it('fails naming both remedies when neither arm resolves', () => {
    expect(() => resolveRoute({}, undefined))
      .toThrow(/set provider and model together on the memory-extract row, or send one message in this session first/u)
  })
})
