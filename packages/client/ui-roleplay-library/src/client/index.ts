/**
 * Character library plugin, browser half. Two registrations sharing one store
 * handle: an entry at the sidebar foot that opens the page, and the page
 * itself in the frame-wide overlay layer. Records are read and written
 * through the generated characterLibrary Remote; the Host owns validation and
 * both timestamps. Export discipline: packages/client/AGENTS.md.
 * @module @deepseek-ai/dsh-client-ui-roleplay-library/client
 */

import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type { ConnectionHandle } from '@deepseek-ai/dsh-api-remotes/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
// Type-only: pulls the generated Remote API and ctx.remote merge through the Client assembly boundary.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
// Type-only: pulls the ui-sidebar SlotMap merge (the footer-action entry).
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
// Type-only: pulls the ui-layout SlotMap merge (the frame overlay entry).
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {
  CharacterCard,
  CharacterCardInput,
  CharacterMemory,
  Lorebook,
} from '@deepseek-ai/dsh-roleplay-character/types'
import type {
  CardExportFormat,
  ExportedFile,
} from '@deepseek-ai/dsh-roleplay-character-sillytavern/types'
import { LibraryLauncher } from './LibraryLauncher.tsx'
import { LibraryOverlay } from './LibraryOverlay.tsx'
import { PinnedSection } from './PinnedSection.tsx'
import { createLibraryStore } from './store.ts'
import { createPinStore, togglePin } from './pins.ts'
import type { LibraryInjected, MemoryCeilings, PinnedCard, PinnedSectionInjected } from './slots.ts'
import { en, zh } from './locales.ts'

export type { LibraryTab, PendingDelete } from './store.ts'
export { createLibraryStore } from './store.ts'
export { createPinStore, togglePin } from './pins.ts'
export type { PinnedCharacters } from './pins.ts'
export { PinnedSection, resolvePinned } from './PinnedSection.tsx'
export type {
  LibraryInjected, LibraryLauncherProps, LibraryOverlayProps, LibraryStore, PinnedCard,
  PinnedSectionInjected, PinnedSectionProps, Translate,
} from './slots.ts'
export type { LibraryKey } from './locales.ts'

/** Dictionary namespace owned by this plugin. */
const NS = 'roleplayLibrary'

/** This page's own overlay cell, kept distinct from every shipped entry. */
const OVERLAY_ID = 'roleplay-library'

/**
 * Required services: the slot registry, the library Remote namespace, and the
 * copy. Both target slots belong to other packages, so the registrations wait
 * on their declarations through `slots.inject` rather than on apply order.
 */
export const inject = [
  'slots', 'sessions', 'workspaces', 'connection', 'remote', 'remote.characterLibrary',
  'remote.characterCodec', 'remote.roleplayConfig', 'locale',
]

/**
 * The agent composition a character card needs: the preset that mounts the
 * persona section, the lorebook injection, and the scene plugin whose
 * projection the scene panel reads.
 */
const ROLEPLAY_PRESET = 'roleplay'

/**
 * Unwrap one Remote reply. The generated face wraps every business result in
 * a carrier envelope, so a transport failure arrives as the `ok: false`
 * branch rather than a rejection; the page shows a failure either way, and
 * turning it into a rejection here keeps that one code path.
 * @param call - the pending Remote invocation.
 * @returns the business value.
 */
async function unwrap<T>(call: Promise<{ ok: true; value: T } | { ok: false; error: { message: string } }>): Promise<T> {
  const result = await call
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

/**
 * Register the library entry and its page.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-roleplay-library: dictionaries')

  // One handle shared by both registrations: the entry writes `open` and the
  // page reads it, which is the whole reason this state is a store and not
  // component-local.
  const store = createLibraryStore()

  // The pin set is a browser preference restored from localStorage, so a
  // reload finds the same rows in the sidebar.
  const pins = createPinStore()

  const connection = ctx.get('connection') as ConnectionHandle
  const library = ctx.remote.characterLibrary
  const codec = ctx.remote.characterCodec
  const selection = ctx.remote.roleplayConfig
  const injected = (): LibraryInjected => ({
    listCharacters: () => unwrap<CharacterCard[]>(library.listCharacters()),
    putCharacter: (card: CharacterCardInput) => unwrap<CharacterCard>(library.putCharacter(card)),
    deleteCharacter: async (id) => {
      await unwrap<boolean>(library.deleteCharacter(id as CharacterCard['id']))
    },
    listMemories: (characterId: string) =>
      unwrap<CharacterMemory[]>(library.listMemories(characterId as CharacterCard['id'])),
    deleteMemory: async (id: string) => {
      await unwrap<boolean>(library.deleteMemory(id as CharacterMemory['id']))
    },
    memoryCeilings: () => unwrap<MemoryCeilings>(selection.memoryCeilings()),
    listLorebooks: () => unwrap<Lorebook[]>(library.listLorebooks()),
    putLorebook: (lorebook: Lorebook) => unwrap<Lorebook>(library.putLorebook(lorebook)),
    deleteLorebook: async (id) => {
      await unwrap<boolean>(library.deleteLorebook(id as Lorebook['id']))
    },
    // Ids only have to be distinct within the library; the Host validates
    // every stored record and rejects a collision by overwriting nothing it
    // was not asked to.
    newId: () => crypto.randomUUID(),
    importCard: async (base64: string, format: CardExportFormat) => {
      await unwrap<CharacterCard>(codec.importCard(base64, format))
    },
    exportCard: (id: string, format: CardExportFormat) =>
      unwrap<ExportedFile>(codec.exportCard(id as CharacterCard['id'], format)),
    importLorebook: async (base64: string, name: string) => {
      await unwrap<Lorebook>(codec.importLorebook(base64, name))
    },
    exportLorebook: (id: string) => unwrap<ExportedFile>(codec.exportLorebook(id as Lorebook['id'])),
    hooks: { pins },
    togglePin: (id: string) => { pins.set(togglePin(pins.getSnapshot(), id)) },
    playCharacter,
  })

  /**
   * Put one session on the roleplay composition.
   *
   * The card only reaches a model through the roleplay preset: the persona
   * section, the lorebook injection, the scene tools, and the `scene`
   * projection the panel reads all live in plugins that preset mounts, and a
   * session left on the deployment default carries none of them however
   * carefully its selection is recorded.
   *
   * The swap must precede the selection write, because the Host refuses to
   * recompose a session that has started and the selection itself starts one
   * by speaking the card's greeting.
   * @param sessionId - the session to recompose.
   */
  const composeRoleplay = async (sessionId: SessionId): Promise<void> => {
    const response = await connection.api.agentPresets.select({
      sessionId,
      agentPreset: ROLEPLAY_PRESET,
    })
    if (!response.result.ok) throw new Error(response.result.error.message)
  }

  /**
   * The session a character should be played in.
   *
   * `connectWorkspace` is the same call the New Session button makes, and it
   * already reuses a workspace's blank session rather than piling up empty
   * ones: picking a character off an untouched screen lands in that screen's
   * session, and picking one mid-conversation starts a new session instead of
   * recasting the conversation a person is already in. The workspace is
   * resolved the way the shell resolves it — the current session's, then the
   * most recent. With no workspace at all there is nothing to connect, and
   * only the current session is available to write to.
   * @returns the session to select the character for, or undefined when there is none.
   */
  const sessionToPlayIn = async (): Promise<SessionId | undefined> => {
    const current = ctx.sessions.list.getSnapshot().current
    const workspaces = ctx.workspaces.list.getSnapshot()
    const target = (current === undefined
      ? undefined
      : workspaces.items.find(item => item.sessionIds.includes(current))?.workspaceId)
      ?? workspaces.recentWorkspaceId
    if (target === undefined) return current
    return await ctx.workspaces.connectWorkspace(target)
  }

  /**
   * Start playing one card: select it for a session and open that session.
   *
   * The whole selection is replaced on write, so the existing one is read
   * first — playing a card must not silently drop the lorebooks, skills, or
   * ruleset a person chose in the panel.
   * @param id - the card to play.
   */
  const playCharacter = async (id: string): Promise<void> => {
    const sessionId = await sessionToPlayIn()
    if (sessionId === undefined) return
    await composeRoleplay(sessionId)
    const current = await unwrap(selection.get(sessionId))
    await unwrap(selection.set(sessionId, {
      characterId: id as CharacterCard['id'],
      lorebookIds: current?.lorebookIds ?? [],
      rulesetEnabled: current?.rulesetEnabled ?? true,
      rulesetOverride: current?.rulesetOverride ?? null,
    }))
    ctx.sessions.open(sessionId)
  }

  ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register(
    { name: 'sidebar.footer.action', id: OVERLAY_ID, store, locale: NS },
    LibraryLauncher,
  ))
  ctx.slots.inject('shell.overlay', () => ctx.slots.register(
    { name: 'shell.overlay', id: OVERLAY_ID, store, inject: injected, locale: NS },
    LibraryOverlay,
  ))
  ctx.slots.inject('sidebar.sections', () => ctx.slots.register({
    name: 'sidebar.sections',
    id: OVERLAY_ID,
    order: 0,
    locale: NS,
    inject: (): PinnedSectionInjected => ({
      hooks: { pins },
      listCharacters: async (): Promise<PinnedCard[]> => {
        const cards = await unwrap<CharacterCard[]>(library.listCharacters())
        return cards.map(card => ({
          id: card.id,
          name: card.name,
          ...(card.avatar === undefined ? {} : { avatar: card.avatar }),
        }))
      },
      playCharacter,
    }),
  }, PinnedSection))
}
