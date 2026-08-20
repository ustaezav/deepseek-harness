/**
 * Roleplay scene plugin, browser half: two registrations over one vocabulary.
 *
 * A view tab shows the folded scene through `useProjection('scene')`, and a
 * Conversation Node puts one badge in the transcript at each recorded change.
 * They are separate on purpose — the badge is what a reader sees while the
 * roleplay runs, and the panel is what they open when they want the whole
 * standing state — and neither reads the other's data.
 * @module @deepseek-ai/dsh-client-ui-roleplay-scene/client
 */

import type { ClientContext, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the generated Remote API and ctx.remote merge through the Client assembly boundary.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
// Type-only: pulls the ui-conversation SlotMap merge (the view ring and the chat-node seat).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
import { SceneView } from './ScenePanel.tsx'
import type { RoleplaySceneInjected, SceneRow } from './slots.ts'
import { en, zh } from './locales.ts'

export { ScenePanel, SceneView, groupByType, overwrittenBy } from './ScenePanel.tsx'
export type {
  RoleplaySceneInjected, ScenePanelBodyProps, ScenePanelProps, SceneRow, Translate,
} from './slots.ts'
export type { RoleplaySceneKey } from './locales.ts'

/** Dictionary namespace owned by this plugin. */
const NS = 'roleplayScene'

/** This tab's own entry id in the view ring. */
const VIEW_ID = 'roleplay-scene'

/** Where this tab sits in the ring: after the roleplay selection tab. */
const VIEW_ORDER = 21

/** Required services: the slot registry, the selection Remote namespace, and the copy. */
export const inject = ['slots', 'remote', 'remote.roleplayConfig', 'locale']

/**
 * Unwrap one Remote reply. The generated face wraps every business result in
 * a carrier envelope, so a rejected call arrives as the `ok: false` branch
 * rather than a rejection; the panel shows a failure either way, and turning
 * it into a rejection here keeps that one code path.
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
 * Register the scene view tab.
 *
 * Scene changes are NOT rendered into the transcript: a change the model made
 * is already visible as the `scene_set` or `scene_remove` tool call that made
 * it, and a change seeded from a card is opening state rather than something
 * that happened in the conversation. The panel is where the folded scene is
 * read.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-roleplay-scene: dictionaries')
  // Registration-time text (the view tab label) reads through the bound
  // translate as a thunk, so it follows the active locale without
  // re-registration.
  const t = ctx.locale.bind(NS)
  const selection = ctx.remote.roleplayConfig

  ctx.slots.inject('conversation.view', () => ctx.slots.register({
    name: 'conversation.view',
    id: VIEW_ID,
    order: VIEW_ORDER,
    locale: NS,
    label: () => t('view.title'),
    inject: (sessionId: SessionId): RoleplaySceneInjected => ({
      openingScene: async () => rows(await unwrap(selection.openingScene(sessionId))),
      reseed: async () => { await unwrap(selection.reseedScene(sessionId)) },
    }),
  }, SceneView))
}

/**
 * Widen Host scene entries to what the browser displays. A browser mints no
 * ids; it echoes back the ones the log gave it.
 * @param entries - the Host's entries.
 * @returns the same entries with the branded id widened.
 */
function rows(entries: readonly { id: string; type: string; name: string; description: string }[]): SceneRow[] {
  return entries.map(entry => ({
    id: entry.id,
    type: entry.type,
    name: entry.name,
    description: entry.description,
  }))
}
