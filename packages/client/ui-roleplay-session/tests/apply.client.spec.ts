// @vitest-environment jsdom
/**
 * The plugin body: what it registers, that the registration waits on the view
 * ring's declaration rather than on apply order, that its injected face
 * unwraps the carrier envelope and reduces records to picker options, and
 * that teardown leaves nothing behind.
 */
import { Context, Service } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { usePinnedBrowserLanguages } from '@deepseek-ai/dsh-client-test-runtime'
import { CharacterId } from '@deepseek-ai/dsh-roleplay-character'
import { apply, inject } from '../src/client/index.ts'
import type { RoleplaySessionInjected } from '../src/client/slots.ts'
import { RoleplayView } from '../src/client/RoleplayPanel.tsx'

// The service reads its initial locale from the browser; these specs assert
// the shipped Chinese copy, so they state the browser they assume.
usePinnedBrowserLanguages('zh-CN')

const ok = <T>(value: T) => ({ ok: true as const, value })
const failed = (message: string) => ({ ok: false as const, error: { message } })

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const library = {
    listCharacters: vi.fn(async () => ok([{ id: 'mira', name: 'Mira', description: 'ignored' }])),
    listLorebooks: vi.fn(async () => ok([{ id: 'harbour', name: 'Harbour' }])),
  }
  const roleplayConfig = {
    get: vi.fn(async () => ok(null)),
    set: vi.fn(async (_sessionId: string, config: unknown) => ok(config)),
  }
  const memoryExtract = {
    propose: vi.fn(async () => ok({ characterId: 'mira', memories: [], cardEdits: [] })),
    apply: vi.fn(async () => ok({ memories: 0, cardEdits: [] })),
  }
  // `remote` must be a real Service for the dotted `remote.roleplayConfig`
  // injection to resolve, exactly as the Client assembly mounts it.
  class RemoteService extends Service {
    constructor(serviceCtx: Context) {
      super(serviceCtx, 'remote')
    }
  }
  new RemoteService(ctx)
  ctx.provide('remote.roleplayConfig', roleplayConfig)
  ctx.provide('remote.characterLibrary', library)
  ctx.provide('remote.characterMemoryExtract', memoryExtract)
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale)
  return {
    ctx, slots: ctx.get('slots') as SlotRegistry, locale, library, roleplayConfig, memoryExtract,
  }
}

/** Declare the host-owned view ring through one root registration. */
function declare(slots: SlotRegistry): () => void {
  return slots.register({
    name: 'root',
    children: { 'conversation.view': { kind: 'list', scope: 'session' } },
  } as never, () => null)
}

const injectedFace = (slots: SlotRegistry): RoleplaySessionInjected =>
  (slots.entries('conversation.view')[0]!.inject as unknown as
    (sessionId: string) => RoleplaySessionInjected)('s1')

describe('ui-roleplay-session apply', () => {
  it('declares the services it drives, including the Remote namespace', () => {
    expect(inject).toEqual([
      'slots', 'remote', 'remote.characterLibrary', 'remote.roleplayConfig',
      'remote.characterMemoryExtract', 'locale',
    ])
  })

  it('registers the view tab when the ring is declared before apply', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const entry = b.slots.entries('conversation.view')[0]!
    expect(entry.component).toBe(RoleplayView)
    expect(entry.options.id).toBe('roleplay')
    expect(entry.options.order).toBe(20)
    expect(entry.locale).toBe('roleplaySession')
    expect(b.locale.bind('roleplaySession')('view.title')).toBe('扮演设置')
  })

  it('registers when the ring is declared after apply, since apply order is unconstrained', async () => {
    const b = await bench()
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    declare(b.slots)
    await Promise.resolve()
    expect(b.slots.entries('conversation.view')[0]!.component).toBe(RoleplayView)
  })

  it('reduces library records to picker options, so the panel never holds a record', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const face = injectedFace(b.slots)

    await expect(face.listCharacters()).resolves.toEqual([{ id: 'mira', name: 'Mira' }])
    await expect(face.listLorebooks()).resolves.toEqual([{ id: 'harbour', name: 'Harbour' }])
  })

  it('sends the whole selection for the session the tab belongs to', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    await injectedFace(b.slots).save({
      characterId: 'mira',
      lorebookIds: ['harbour'],
      rulesetEnabled: true,
      rulesetOverride: null,
    })

    expect(b.roleplayConfig.set).toHaveBeenCalledWith('s1', {
      characterId: 'mira',
      lorebookIds: ['harbour'],
      rulesetEnabled: true,
      rulesetOverride: null,
    }, undefined)
  })

  it('rejects on a carrier failure, so the panel can name what the Host said', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    b.roleplayConfig.set.mockImplementationOnce(async () => failed('no character card') as never)

    await expect(injectedFace(b.slots).save({
      characterId: 'absent',
      lorebookIds: [],
      rulesetEnabled: true,
      rulesetOverride: null,
    })).rejects.toThrow('no character card')
  })

  it('proposes against the session the tab belongs to, so a second tab cannot condense this one', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()

    await expect(injectedFace(b.slots).propose()).resolves.toEqual({
      characterId: 'mira',
      memories: [],
      cardEdits: [],
    })
    expect(b.memoryExtract.propose).toHaveBeenCalledWith('s1')
  })

  it('forwards only what the gate accepted, so an unchecked proposal cannot reach the library', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const accepted = {
      characterId: CharacterId('mira'),
      memories: [{ kind: 'promise' as const, title: 'Return the lantern', content: 'Teo promised to bring it back.' }],
      cardEdits: [{ field: 'scenario' as const, after: 'Evening shift at Kelmarrow.' }],
    }

    await injectedFace(b.slots).applyMemories(accepted)

    expect(b.memoryExtract.apply).toHaveBeenCalledWith('s1', accepted)
  })

  it('unregisters the tab on teardown (HMR safety)', async () => {
    const b = await bench()
    declare(b.slots)
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    await fiber.dispose()
    expect(b.slots.entries('conversation.view')).toHaveLength(0)
  })
})
