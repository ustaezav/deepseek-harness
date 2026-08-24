/**
 * Roleplay selection plugin, browser half: one entry in the conversation view
 * ring. Projection-mode surface — the live selection arrives through
 * `useProjection('roleplayConfig')`, so this plugin owns no store, no refresh
 * chain, and no event listener. The inject face carries the three catalogs
 * the pickers offer and the single write verb.
 *
 * The trade-off the view ring imposes: opening this tab replaces the chat
 * view while it is open. The session `details` column is `kind: 'single'` and
 * ui-conversation occupies it, so a panel beside the transcript does not
 * exist to take.
 * @module @deepseek-ai/dsh-client-ui-roleplay-session/client
 */

import type { ClientContext, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the generated Remote API and ctx.remote merge through the Client assembly boundary.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
// Type-only: pulls the ui-conversation SlotMap merge (the view ring).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { CharacterId, LorebookId } from '@deepseek-ai/dsh-roleplay-character/types'
import type { AcceptedProposal } from '@deepseek-ai/dsh-roleplay-character-llm/types'
import { RoleplayView } from './RoleplayPanel.tsx'
import type { RecordOption, RoleplaySelection, RoleplaySessionInjected } from './slots.ts'
import { en, zh } from './locales.ts'

export { RoleplayPanel, RoleplayView, sameSelection, toggle } from './RoleplayPanel.tsx'
export { FieldDiff, MemoryGate, selected } from './MemoryGate.tsx'
export type { MemoryGateInjected, MemoryGateProps } from './memory-slots.ts'
export type {
  RecordOption, RoleplayPanelBodyProps, RoleplayPanelProps, RoleplaySelection,
  RoleplaySessionInjected, Translate,
} from './slots.ts'
export type { RoleplaySessionKey } from './locales.ts'

/** Dictionary namespace owned by this plugin. */
const NS = 'roleplaySession'

/** This tab's own entry id in the view ring. */
const VIEW_ID = 'roleplay'

/** Where this tab sits in the ring: after chat and the trajectory views. */
const VIEW_ORDER = 20

/**
 * Required services: the slot registry, the character-library and selection
 * Remote namespaces, and the copy.
 */
export const inject = [
  'slots', 'remote', 'remote.characterLibrary', 'remote.roleplayConfig',
  'remote.characterMemoryExtract', 'locale',
]

/**
 * Unwrap one Remote reply. The generated face wraps every business result in
 * a carrier envelope, so a rejected selection arrives as the `ok: false`
 * branch rather than a rejection; the panel shows a failure either way, and
 * turning it into a rejection here keeps that one code path.
 * @param call - the pending Remote invocation.
 * @returns the business value.
 */
async function unwrap<T>(
  call: Promise<{ ok: true; value: T } | { ok: false; error: { message: string } }>,
): Promise<T> {
  const result = await call
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

/**
 * Register the roleplay view tab.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-roleplay-session: dictionaries')
  // Registration-time text (the view tab label) reads through the bound
  // translate as a thunk, so it follows the active locale without
  // re-registration.
  const t = ctx.locale.bind(NS)
  const library = ctx.remote.characterLibrary
  const selection = ctx.remote.roleplayConfig
  const extract = ctx.remote.characterMemoryExtract

  ctx.slots.inject('conversation.view', () => ctx.slots.register({
    name: 'conversation.view',
    id: VIEW_ID,
    order: VIEW_ORDER,
    locale: NS,
    label: () => t('view.title'),
    inject: (sessionId: SessionId): RoleplaySessionInjected => ({
      listCharacters: async () => named(await unwrap(library.listCharacters())),
      listLorebooks: async () => named(await unwrap(library.listLorebooks())),
      save: async (config: RoleplaySelection) => {
        await unwrap(selection.set(sessionId, {
          characterId: config.characterId as CharacterId | null,
          lorebookIds: config.lorebookIds as LorebookId[],
          rulesetEnabled: config.rulesetEnabled,
          rulesetOverride: config.rulesetOverride,
        }, undefined))
      },
      propose: () => unwrap(extract.propose(sessionId)),
      applyMemories: async (acceptedProposal: AcceptedProposal) => {
        await unwrap(extract.apply(sessionId, acceptedProposal))
      },
    }),
  }, RoleplayView))
}

/**
 * Reduce a library listing to what a picker shows. The panel never holds a
 * whole record: it echoes back the id the listing gave it, and the Host
 * resolves that against the library on every write.
 * @param records - the listed records.
 * @returns the picker options in listing order.
 */
function named(records: readonly { id: string; name: string }[]): RecordOption[] {
  return records.map(record => ({ id: record.id, name: record.name }))
}
