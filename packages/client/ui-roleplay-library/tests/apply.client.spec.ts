// @vitest-environment jsdom
/**
 * The plugin body: what it registers, that both registrations wait on their
 * owners' declarations rather than on apply order, that its injected face
 * unwraps the carrier envelope, and that teardown leaves nothing behind.
 */
import { Context, Service } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { usePinnedBrowserLanguages } from '@deepseek-ai/dsh-client-test-runtime'
import { apply, inject } from '../src/client/index.ts'
import type { LibraryInjected, PinnedSectionInjected } from '../src/client/slots.ts'
import { LibraryLauncher } from '../src/client/LibraryLauncher.tsx'
import { LibraryOverlay } from '../src/client/LibraryOverlay.tsx'

// The service reads its initial locale from the browser; these specs assert
// the shipped Chinese copy, so they state the browser they assume.
usePinnedBrowserLanguages('zh-CN')

const ok = <T>(value: T) => ({ ok: true as const, value })

/** The stored roleplay selection, as the Remote face returns it. */
interface Selection {
  characterId: string | null
  lorebookIds: string[]
  rulesetEnabled: boolean
  rulesetOverride: string | null
}
const failed = (message: string) => ({ ok: false as const, error: { message } })

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const library = {
    listCharacters: vi.fn(async () => ok([{ id: 'mira' }])),
    getCharacter: vi.fn(async () => ok(null)),
    putCharacter: vi.fn(async (card: unknown) => ok(card)),
    deleteCharacter: vi.fn(async () => ok(true)),
    listLorebooks: vi.fn(async () => ok([{ id: 'harbour' }])),
    getLorebook: vi.fn(async () => ok(null)),
    putLorebook: vi.fn(async (book: unknown) => ok(book)),
    deleteLorebook: vi.fn(async () => ok(true)),
    listMemories: vi.fn(async (_id: string) => ok([{ id: 'm1', kind: 'summary' }])),
    deleteMemory: vi.fn(async (_id: string) => ok(true)),
  }
  // `remote` must be a real Service for the dotted `remote.characterLibrary`
  // injection to resolve, exactly as the Client assembly mounts it.
  class RemoteService extends Service {
    constructor(serviceCtx: Context) {
      super(serviceCtx, 'remote')
    }
  }
  const codec = {
    importCard: vi.fn(async (_base64: string, _format: string) => ok({ id: 'imported' })),
    exportCard: vi.fn(async (_id: string, _format: string) =>
      ok({ filename: 'mira.json', mediaType: 'application/json', base64: 'e30=' })),
    importLorebook: vi.fn(async (_base64: string, _name: string) => ok({ id: 'imported-book' })),
    exportLorebook: vi.fn(async (_id: string) =>
      ok({ filename: 'harbour.json', mediaType: 'application/json', base64: 'e30=' })),
  }
  const roleplayConfig = {
    memoryCeilings: vi.fn(async () => ok({ maxInjectedMemories: 40, maxInjectedChars: 12_000 })),
    get: vi.fn(async () => ok<Selection | null>({
      characterId: null, lorebookIds: ['harbour'], rulesetEnabled: true, rulesetOverride: 'stay in character',
    })),
    set: vi.fn(async (_id: string, config: unknown) => ok(config)),
  }
  const sessions = {
    list: { getSnapshot: () => ({ current: 's1' as string | undefined }) },
    open: vi.fn(),
  }
  const workspaces = {
    list: {
      getSnapshot: () => ({
        items: [{ workspaceId: 'w1', sessionIds: ['s1'] }],
        recentWorkspaceId: 'w1' as string | undefined,
      }),
    },
    connectWorkspace: vi.fn(async () => 's1'),
  }
  const openingCompose = {
    compose: vi.fn(async () => ok({
      characterId: 'mira', greeting: 'A week is a long time.', scene: [],
      origin: { kind: 'composed', provider: 'deepseek', model: 'deepseek-chat' },
    })),
  }
  new RemoteService(ctx)
  ctx.provide('remote.characterLibrary', library)
  ctx.provide('remote.characterCodec', codec)
  ctx.provide('remote.roleplayConfig', roleplayConfig)
  ctx.provide('remote.characterOpeningCompose', openingCompose)
  ctx.provide('sessions', sessions)
  ctx.provide('workspaces', workspaces)
  type PresetReply = { result: { ok: true; value: { agentPreset: string } } | { ok: false; error: { message: string } } }
  const selectPreset = vi.fn(
    async (_payload: { sessionId: string; agentPreset: string }): Promise<PresetReply> =>
      ({ result: ok({ agentPreset: 'roleplay' }) }),
  )
  ctx.provide('connection', { api: { agentPresets: { select: selectPreset } } })
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale)
  return {
    ctx, slots: ctx.get('slots') as SlotRegistry, locale, library, codec, roleplayConfig,
    sessions, workspaces, selectPreset, openingCompose,
  }
}

/** Declare the three host-owned holes through one root registration. */
function declare(slots: SlotRegistry): () => void {
  return slots.register({
    name: 'root',
    children: {
      'sidebar.footer.action': { kind: 'list', scope: 'root' },
      'sidebar.sections': { kind: 'list', scope: 'root' },
      'shell.overlay': { kind: 'list', scope: 'root' },
    },
  } as never, () => null)
}

const injectedFace = (slots: SlotRegistry): LibraryInjected =>
  (slots.entries('shell.overlay')[0]!.inject as unknown as () => LibraryInjected)()

const pinnedFace = (slots: SlotRegistry): PinnedSectionInjected =>
  (slots.entries('sidebar.sections')[0]!.inject as unknown as () => PinnedSectionInjected)()

describe('ui-roleplay-library apply', () => {
  it('declares the services it drives, including the Remote namespace', () => {
    expect(inject).toEqual([
      'slots', 'sessions', 'workspaces', 'connection', 'remote', 'remote.characterLibrary',
      'remote.characterCodec', 'remote.roleplayConfig', 'remote.characterOpeningCompose', 'locale',
    ])
  })

  it('registers both surfaces when their declarations arrive before apply', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    expect(b.slots.entries('sidebar.footer.action')[0]!.component).toBe(LibraryLauncher)
    expect(b.slots.entries('shell.overlay')[0]!.component).toBe(LibraryOverlay)
    expect(b.slots.entries('shell.overlay')[0]!.locale).toBe('roleplayLibrary')
    expect(b.locale.bind('roleplayLibrary')('entry.open')).toBe('角色库')
  })

  it('registers when the declarations arrive after apply, since apply order is unconstrained', async () => {
    const b = await bench()
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    declare(b.slots)
    await Promise.resolve()
    expect(b.slots.entries('shell.overlay')[0]!.component).toBe(LibraryOverlay)
  })

  it('gives both registrations the same store, which is why the entry can open the page', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    // The handle is the registration's identity for the store; both entries
    // resolve to the same one, which is what lets the entry open the page.
    const entryStore = (b.slots.entries('sidebar.footer.action')[0] as { store?: unknown }).store
    const pageStore = (b.slots.entries('shell.overlay')[0] as { store?: unknown }).store
    expect(entryStore).toBeDefined()
    expect(entryStore).toBe(pageStore)
  })

  it('unwraps the carrier envelope so the page sees business values', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const face = injectedFace(b.slots)

    await expect(face.listCharacters()).resolves.toEqual([{ id: 'mira' }])
    await expect(face.listLorebooks()).resolves.toEqual([{ id: 'harbour' }])
    await face.putCharacter({ id: 'mira' } as never)
    expect(b.library.putCharacter).toHaveBeenCalledWith({ id: 'mira' })
    await face.putLorebook({ id: 'harbour' } as never)
    expect(b.library.putLorebook).toHaveBeenCalledWith({ id: 'harbour' })
    await face.deleteCharacter('mira')
    expect(b.library.deleteCharacter).toHaveBeenCalledWith('mira')
    await face.deleteLorebook('harbour')
    expect(b.library.deleteLorebook).toHaveBeenCalledWith('harbour')
  })

  it('shares one pin set between the page and the sidebar section', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const page = injectedFace(b.slots)
    const section = pinnedFace(b.slots)
    // One store, or the sidebar would not learn about a pin made on the page.
    expect(section.hooks.pins).toBe(page.hooks.pins)
    page.togglePin('mira')
    expect(section.hooks.pins.getSnapshot()).toEqual(['mira'])
    page.togglePin('mira')
    expect(section.hooks.pins.getSnapshot()).toEqual([])
  })

  it('plays a pinned card without dropping the session\'s other selections', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    await pinnedFace(b.slots).playCharacter('mira')
    // The Host replaces the whole selection on write, so a click that sent
    // only the card would silently discard the lorebooks, skills, and override
    // a person chose in the panel.
    // The third argument is asserted rather than omitted: the Remote's argument
    // list is positional and its arity is exact, so a caller that stops at two
    // fails at the wire even though it type-checks.
    expect(b.roleplayConfig.set).toHaveBeenCalledWith('s1', {
      characterId: 'mira',
      lorebookIds: ['harbour'],
      rulesetEnabled: true,
      rulesetOverride: 'stay in character',
    }, undefined)
  })

  it('sends empty selections for a session that has none yet', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    b.roleplayConfig.get.mockImplementationOnce(async () => ok(null))
    await pinnedFace(b.slots).playCharacter('mira')
    expect(b.roleplayConfig.set).toHaveBeenCalledWith('s1', {
      characterId: 'mira',
      lorebookIds: [],
      rulesetEnabled: true,
      rulesetOverride: null,
    }, undefined)
  })

  it('connects the workspace the current session belongs to, so play lands beside it', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    await pinnedFace(b.slots).playCharacter('mira')
    expect(b.workspaces.connectWorkspace).toHaveBeenCalledWith('w1')
  })

  it('falls back to the most recent workspace when the current session belongs to none', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    b.workspaces.list.getSnapshot = () => ({ items: [], recentWorkspaceId: 'w9' })
    b.workspaces.connectWorkspace.mockImplementationOnce(async () => 's9')
    await pinnedFace(b.slots).playCharacter('mira')
    expect(b.workspaces.connectWorkspace).toHaveBeenCalledWith('w9')
    expect(b.roleplayConfig.set).toHaveBeenCalledWith('s9', expect.anything(), undefined)
  })

  it('composes the roleplay preset, without which the card never reaches a model', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    await pinnedFace(b.slots).playCharacter('mira')
    // The persona section, the lorebook injection, the scene tools, and the
    // `scene` projection the panel reads all live in plugins this preset
    // mounts; a session left on the deployment default carries none of them.
    expect(b.selectPreset).toHaveBeenCalledWith({ sessionId: 's1', agentPreset: 'roleplay' })
  })

  it('composes before it writes, because the selection starts the session it would recompose', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const order: string[] = []
    b.selectPreset.mockImplementationOnce(async () => {
      order.push('preset')
      return { result: ok({ agentPreset: 'roleplay' }) }
    })
    b.roleplayConfig.set.mockImplementationOnce(async (_id: string, config: unknown) => {
      order.push('selection')
      return ok(config)
    })
    await pinnedFace(b.slots).playCharacter('mira')
    expect(order).toEqual(['preset', 'selection'])
  })

  it('writes no selection when the composition is refused, rather than one that does nothing', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    b.selectPreset.mockImplementationOnce(async () =>
      ({ result: { ok: false as const, error: { message: 'session has already started' } } }))
    await expect(pinnedFace(b.slots).playCharacter('mira'))
      .rejects.toThrow('session has already started')
    expect(b.roleplayConfig.set).not.toHaveBeenCalled()
    expect(b.sessions.open).not.toHaveBeenCalled()
  })

  it('opens the session it played the card in, so the click lands somewhere visible', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    await pinnedFace(b.slots).playCharacter('mira')
    expect(b.sessions.open).toHaveBeenCalledWith('s1')
  })

  it('writes nothing when there is no workspace and no session to write to', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    b.sessions.list.getSnapshot = () => ({ current: undefined })
    b.workspaces.list.getSnapshot = () => ({ items: [], recentWorkspaceId: undefined })
    await pinnedFace(b.slots).playCharacter('mira')
    expect(b.roleplayConfig.set).not.toHaveBeenCalled()
    expect(b.sessions.open).not.toHaveBeenCalled()
  })

  it('reduces the library listing to what a sidebar row draws', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    b.library.listCharacters.mockImplementationOnce(async () =>
      ok([{ id: 'mira', name: 'Mira', avatar: 'data:image/png;base64,AA', description: 'A navigator.' }]))
    await expect(pinnedFace(b.slots).listCharacters())
      .resolves.toEqual([{ id: 'mira', name: 'Mira', avatar: 'data:image/png;base64,AA' }])
    // A card with no portrait carries no avatar key at all, so the row draws
    // its initial rather than an empty image.
    b.library.listCharacters.mockImplementationOnce(async () => ok([{ id: 'juno', name: 'Juno' }]))
    await expect(pinnedFace(b.slots).listCharacters())
      .resolves.toEqual([{ id: 'juno', name: 'Juno' }])
  })

  it('rejects on a carrier failure, so the page can name what the Host said', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    b.library.listCharacters.mockImplementationOnce(async () => failed('backend down') as never)
    await expect(injectedFace(b.slots).listCharacters()).rejects.toThrow('backend down')
  })

  it('mints distinct ids for records a person creates', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const { newId } = injectedFace(b.slots)
    expect(newId()).not.toBe(newId())
  })

  it('unregisters every entry on teardown (HMR safety)', async () => {
    const b = await bench()
    declare(b.slots)
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    await fiber.dispose()
    expect(b.slots.entries('sidebar.footer.action')).toHaveLength(0)
    expect(b.slots.entries('shell.overlay')).toHaveLength(0)
  })
})

describe('ui-roleplay-library interchange face', () => {
  it('sends a picked card payload and its format to the Host codec', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    await injectedFace(b.slots).importCard('QUJD', 'png')
    expect(b.codec.importCard).toHaveBeenCalledWith('QUJD', 'png')
  })

  it('sends a picked world-info payload with the name the page chose', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    await injectedFace(b.slots).importLorebook('QUJD', 'Kelmarrow')
    expect(b.codec.importLorebook).toHaveBeenCalledWith('QUJD', 'Kelmarrow')
  })

  it('returns the exported file so the page can hand it to the browser', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    await expect(injectedFace(b.slots).exportCard('mira', 'json'))
      .resolves.toEqual({ filename: 'mira.json', mediaType: 'application/json', base64: 'e30=' })
    await expect(injectedFace(b.slots).exportLorebook('harbour'))
      .resolves.toEqual({ filename: 'harbour.json', mediaType: 'application/json', base64: 'e30=' })
  })

  it('rejects on a carrier failure, so the page can name what the Host said', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    b.codec.importCard.mockImplementationOnce(async () => failed('unsupported character card') as never)
    await expect(injectedFace(b.slots).importCard('QUJD', 'json'))
      .rejects.toThrow('unsupported character card')
  })
})

describe('the memory face', () => {
  it('reads one character memories through the library Remote', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()

    expect(await injectedFace(b.slots).listMemories('mira')).toEqual([{ id: 'm1', kind: 'summary' }])
    expect(b.library.listMemories).toHaveBeenCalledWith('mira')
  })

  it('deletes one memory through the library Remote, discarding the existed flag', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()

    // The face drops the Host's existed flag: a delete either happened or
    // rejected, and the page shows neither a boolean nor a distinction.
    await injectedFace(b.slots).deleteMemory('m1')
    expect(b.library.deleteMemory).toHaveBeenCalledWith('m1')
  })

  it('reads the ceilings from the Host rather than carrying numbers in the bundle', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()

    expect(await injectedFace(b.slots).memoryCeilings())
      .toEqual({ maxInjectedMemories: 40, maxInjectedChars: 12_000 })
  })

  it('rejects with the Host message when a memory read fails', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    b.library.listMemories.mockImplementationOnce(async () => failed('no such character') as never)

    await expect(injectedFace(b.slots).listMemories('ghost')).rejects.toThrow('no such character')
  })
})
