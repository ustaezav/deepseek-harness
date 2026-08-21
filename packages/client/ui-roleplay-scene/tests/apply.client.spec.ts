// @vitest-environment jsdom
/**
 * The plugin body: the two registrations it makes, that each waits on its
 * host slot's declaration rather than on apply order, that the injected face
 * unwraps the carrier envelope, and that teardown leaves nothing behind.
 */
import { Context, Service } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { usePinnedBrowserLanguages } from '@deepseek-ai/dsh-client-test-runtime'
import { apply, inject } from '../src/client/index.ts'
import type { RoleplaySceneInjected } from '../src/client/slots.ts'
import { SceneView } from '../src/client/ScenePanel.tsx'

// The service reads its initial locale from the browser; these specs assert
// the shipped Chinese copy, so they state the browser they assume.
usePinnedBrowserLanguages('zh-CN')

const ok = <T>(value: T) => ({ ok: true as const, value })
const failed = (message: string) => ({ ok: false as const, error: { message } })

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const roleplayConfig = {
    openingScene: vi.fn(async () => ok([{ id: 'mira', type: 'character', name: 'Mira', description: 'At the rail.' }])),
    reseedScene: vi.fn(async () => ok([])),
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
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale)
  return { ctx, slots: ctx.get('slots') as SlotRegistry, locale, roleplayConfig }
}

/** Declare the two host-owned slots through one root registration. */
function declare(slots: SlotRegistry): () => void {
  return slots.register({
    name: 'root',
    children: {
      'conversation.view': { kind: 'list', scope: 'session' },
      'conversation.chat.node': { kind: 'keyed', scope: 'session' },
    },
  } as never, () => null)
}

const injectedFace = (slots: SlotRegistry): RoleplaySceneInjected =>
  (slots.entries('conversation.view')[0]!.inject as unknown as
    (sessionId: string) => RoleplaySceneInjected)('s1')

async function mounted() {
  const b = await bench()
  declare(b.slots)
  const fiber = await b.ctx.plugin({ inject: [...inject], apply }).await()
  return { ...b, fiber }
}

describe('ui-roleplay-scene apply', () => {
  it('declares the services it drives, including the Remote namespace', () => {
    expect(inject).toEqual(['slots', 'remote', 'remote.roleplayConfig', 'locale'])
  })

  it('registers the scene view tab after the roleplay selection tab', async () => {
    const b = await mounted()
    const entry = b.slots.entries('conversation.view')[0]!
    expect(entry.component).toBe(SceneView)
    expect(entry.options.id).toBe('roleplay-scene')
    expect(entry.options.order).toBe(21)
    expect(entry.locale).toBe('roleplayScene')
    expect(b.locale.bind('roleplayScene')('view.title')).toBe('场景')
  })

  it('renders no transcript row, because a scene change is already its own tool call', async () => {
    const b = await mounted()
    // A change the model made is visible as the `scene_set` or `scene_remove`
    // call that made it, and a change seeded from a card is opening state
    // rather than something that happened in the conversation.
    expect(b.slots.entries('conversation.chat.node')).toHaveLength(0)
  })

  it('registers when the slots are declared after apply, since apply order is unconstrained', async () => {
    const b = await bench()
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    declare(b.slots)
    await Promise.resolve()
    expect(b.slots.entries('conversation.view')[0]!.component).toBe(SceneView)
  })

  it('serves the selected card\'s opening scene for the session the tab belongs to', async () => {
    const b = await mounted()
    await expect(injectedFace(b.slots).openingScene())
      .resolves.toEqual([{ id: 'mira', type: 'character', name: 'Mira', description: 'At the rail.' }])
    expect(b.roleplayConfig.openingScene).toHaveBeenCalledWith('s1')
  })

  it('sends the re-seed to the Host rather than writing scene events itself', async () => {
    const b = await mounted()
    await injectedFace(b.slots).reseed()
    expect(b.roleplayConfig.reseedScene).toHaveBeenCalledWith('s1')
  })

  it('rejects on a carrier failure, so the panel can name what the Host said', async () => {
    const b = await mounted()
    b.roleplayConfig.reseedScene.mockImplementationOnce(async () => failed('plays no character card') as never)
    await expect(injectedFace(b.slots).reseed()).rejects.toThrow('plays no character card')
  })

  it('withdraws both registrations when its fiber is disposed', async () => {
    const b = await mounted()
    await b.fiber.dispose()
    expect(b.slots.entries('conversation.view')).toHaveLength(0)
    expect(b.slots.entries('conversation.chat.node')).toHaveLength(0)
  })
})
