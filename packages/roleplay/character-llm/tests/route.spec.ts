/**
 * Route resolution: an explicit configured pair, then the caller's fallback
 * candidates in the order it offered them. These tests pin that precedence and
 * the failure message, both of which a user acts on.
 *
 * The precedence is what keeps a call about a session that has already spoken
 * on the route that session was speaking, while a blank session — which is what
 * an opening is composed on — still resolves to the deployment default rather
 * than failing. The failure text belongs to the caller because each names its
 * own row.
 */

import { describe, expect, it } from 'vitest'
import { resolveRoute } from '../src/route.ts'

const ROUTED = { provider: 'routed', model: 'expensive' }
const DEFAULT = { provider: 'default', model: 'house' }

const EXTRACT = {
  operation: 'roleplay-memory-extract',
  remedy: 'set provider and model together on the memory-extract row, '
    + 'or configure a default model for this deployment',
}

const COMPOSE = {
  operation: 'roleplay-opening-compose',
  remedy: 'set provider and model together on the opening-compose row, '
    + 'or configure a default model for this deployment',
}

describe('resolveRoute', () => {
  it('prefers the configured pair over every fallback', () => {
    expect(resolveRoute(
      { provider: 'configured', model: 'cheap' },
      [ROUTED, DEFAULT],
      EXTRACT,
    )).toEqual({ provider: 'configured', model: 'cheap' })
  })

  it('falls back to the route this session last actually used', () => {
    expect(resolveRoute({}, [ROUTED, DEFAULT], EXTRACT)).toEqual(ROUTED)
  })

  it('takes the deployment default when the session has routed nothing yet', () => {
    // The case the opening picker is always in: it composes before the session
    // has sent anything, so there is no routed request to reuse.
    expect(resolveRoute({}, [undefined, DEFAULT], COMPOSE)).toEqual(DEFAULT)
  })

  it('skips a gap rather than stopping at it', () => {
    expect(resolveRoute({}, [undefined, undefined, DEFAULT], COMPOSE)).toEqual(DEFAULT)
  })

  it('ignores a half-set pair rather than dispatching on an empty model', () => {
    expect(resolveRoute({ provider: 'configured' }, [ROUTED], EXTRACT)).toEqual(ROUTED)
  })

  it('ignores an empty-string pair, which a cordis.yml env fallback can produce', () => {
    expect(resolveRoute({ provider: '', model: '' }, [ROUTED], EXTRACT)).toEqual(ROUTED)
  })

  it('fails naming the row and the default when nothing resolves for the extraction call', () => {
    expect(() => resolveRoute({}, [undefined], EXTRACT))
      .toThrow(
        /^roleplay-memory-extract: .*set provider and model together on the memory-extract row, /u,
      )
    expect(() => resolveRoute({}, [], EXTRACT))
      .toThrow(/or configure a default model for this deployment/u)
  })

  it('names the opening-compose row rather than the extraction one', () => {
    expect(() => resolveRoute({}, [undefined], COMPOSE))
      .toThrow(/^roleplay-opening-compose: .*set provider and model together on the opening-compose row/u)
    expect(() => resolveRoute({}, [undefined], COMPOSE)).not.toThrow(/memory-extract/u)
  })
})
