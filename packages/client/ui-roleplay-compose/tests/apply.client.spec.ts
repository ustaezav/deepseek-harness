// @vitest-environment jsdom
/**
 * The two contributions this plugin makes: the chat view's prose variant and
 * the composer's mark source. Both are present while the fiber lives and gone
 * after it is disposed, so composing the plugin out — or hot-replacing it —
 * turns each surface off rather than leaving a stale answer behind.
 */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { usePinnedBrowserLanguages } from '@deepseek-ai/dsh-client-test-runtime'
import type { InputTriggerSource } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import { apply, hasCharacter, inject } from '../src/client/index.ts'

// The service reads its initial locale from the browser; these specs assert
// the shipped Chinese copy, so they state the browser they assume.
usePinnedBrowserLanguages('zh-CN')

interface ProseMode { variant: string; appliesTo: (sessionId: never) => boolean }

const proseMode = (ctx: Context): ProseMode =>
  (ctx as unknown as { get(name: string): ProseMode }).get('chatProseMode')

async function bench() {
  const ctx = new Context()
  const sources: InputTriggerSource[] = []
  const registerSource = vi.fn((source: InputTriggerSource) => {
    sources.push(source)
    return () => { sources.splice(sources.indexOf(source), 1) }
  })
  ctx.provide('inputTriggers', { registerSource, sessionOf: vi.fn() })
  const selections = new Map<string, unknown>([['played', { characterId: 'mira' }]])
  const sessions = {
    binding: (id: string) => selections.has(id)
      ? { session: { projections: { faceOf: () => ({ getSnapshot: () => selections.get(id) }) } } }
      : undefined,
  }
  ctx.provide('sessions', sessions)
  ctx.provide('locale', new LocaleRuntime(ctx))
  const fiber = await ctx.plugin({ inject: [...inject], apply }).await()
  return { ctx, fiber, sources, selections }
}

const session = { sessionId: 's1' } as never
const request = (query: string) =>
  ({ query, position: 'leading', signal: new AbortController().signal }) as never

describe('ui-roleplay-compose apply', () => {
  it('declares the slash pipeline and the dictionaries its labels read from', () => {
    expect(inject).toEqual(['inputTriggers', 'sessions', 'locale'])
  })

  it('claims only the sessions that have a character selected', async () => {
    const b = await bench()
    const mode = proseMode(b.ctx)
    expect(mode.variant).toBe('roleplay')
    // The plugin is composed for the whole deployment, so an ordinary chat
    // must render exactly as it would with the plugin composed out.
    expect(mode.appliesTo('played' as never)).toBe(true)
    b.selections.set('plain', { characterId: null })
    expect(mode.appliesTo('plain' as never)).toBe(false)
    await b.ctx.fiber.dispose()
  })

  it('claims no session the runtime cannot resolve a binding for', async () => {
    const b = await bench()
    expect(proseMode(b.ctx).appliesTo('gone' as never)).toBe(false)
    await b.ctx.fiber.dispose()
  })

  it('reads a character out of a projection snapshot and nothing else', () => {
    expect(hasCharacter({ characterId: 'mira' })).toBe(true)
    expect(hasCharacter({ characterId: '' })).toBe(false)
    expect(hasCharacter({ characterId: null })).toBe(false)
    expect(hasCharacter(null)).toBe(false)
    expect(hasCharacter(undefined)).toBe(false)
  })

  it('offers the three marks, described in the active locale', async () => {
    const b = await bench()
    const candidates = await b.sources[0]!.candidates(session, request(''))
    expect(candidates.map(c => c.name)).toEqual(['dialogue', 'action', 'narration'])
    expect(candidates[2]!.description).toBe('本回合是你在故事之外指引剧情，对模型而非角色说话')
    await b.ctx.fiber.dispose()
  })

  it('narrows the offer by the typed query, so /nar reaches narration alone', async () => {
    const b = await bench()
    const candidates = await b.sources[0]!.candidates(session, request('nar'))
    expect(candidates.map(c => c.name)).toEqual(['narration'])
    await b.ctx.fiber.dispose()
  })

  it('picks into a labelled draft chip whose clipboard form is the slash token', async () => {
    const b = await bench()
    const outcome = b.sources[0]!.onPick({ candidate: { name: 'action' } } as never)
    expect(outcome).toEqual({
      insert: {
        source: 'roleplay',
        ref: 'action',
        label: '动作',
        clipboardText: '/action ',
      },
    })
    await b.ctx.fiber.dispose()
  })

  it('serializes a chip to the marker the prompt section defines, never the clipboard form', async () => {
    const b = await bench()
    const codec = b.sources[0]!.codec!
    await expect(codec.serialize('narration', new AbortController().signal))
      .resolves.toBe('[Narration] ')
    expect(codec.clipboardText('narration')).toBe('/narration ')
    await b.ctx.fiber.dispose()
  })

  it('withdraws both contributions when its fiber is disposed', async () => {
    const b = await bench()
    await b.fiber.dispose()
    expect(proseMode(b.ctx)).toBeUndefined()
    expect(b.sources).toHaveLength(0)
    await b.ctx.fiber.dispose()
  })
})
