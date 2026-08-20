/**
 * Roleplay text surfaces plugin, browser half: two contributions, no UI of its
 * own.
 *
 * The chat view asks the optional `chatProseMode` service how to render
 * assistant markdown; this plugin answers `roleplay`, so quoted dialogue and
 * emphasised action are decorated in the transcript. The composer's slash
 * pipeline asks its registered sources for candidates; this plugin offers three
 * marks the user can put on their own turn. Both surfaces die with this fiber —
 * composing the plugin out of cordis.yml leaves the service absent and the
 * marks unoffered, and every session then behaves as it does in a deployment
 * that never shipped either.
 * @module @deepseek-ai/dsh-client-ui-roleplay-compose/client
 */

import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ChatProseMode } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {
  InputTriggerServiceContract, InputTriggerSource,
} from '@deepseek-ai/dsh-client-ui-input-trigger/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
import { MARKS, markClipboardText, markModelText } from './marks.ts'
import { en, NS, zh, type RoleplayComposeKey } from './locales.ts'

export { MARKS, isMarkRef, markClipboardText, markModelText } from './marks.ts'
export type { MarkRef } from './marks.ts'
export type { RoleplayComposeKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Composer mark-command copy. */
    'roleplayCompose': RoleplayComposeKey
  }
}

/**
 * Whether a session has a character selected, read off the `roleplayConfig`
 * projection the selection service folds.
 *
 * The projection read face is type-erased, so the one field this decision
 * needs is narrowed here rather than importing the Host record type into a
 * browser bundle that has no other use for it.
 * @param value - the projection snapshot.
 * @returns whether a character is selected.
 */
export function hasCharacter(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  const characterId = (value as { characterId?: unknown }).characterId
  return typeof characterId === 'string' && characterId.length > 0
}

/** The projection key carrying the session's roleplay selection. */
const SELECTION_KEY = 'roleplayConfig'

/** Menu group order: after the host commands and the skill roll. */
const SOURCE_ORDER = 3

/** The slash pipeline the marks register into, and the dictionaries their labels read from. */
export const inject = ['inputTriggers', 'sessions', 'locale']

/**
 * Client plugin body: answer the prose-mode question and offer the marks.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  // The variant is per session, not per deployment: a session with no
  // character selected renders exactly as it would with this plugin composed
  // out, which is what keeps an ordinary chat out of the roleplay tones.
  const prose: ChatProseMode = {
    variant: 'roleplay',
    appliesTo: (sessionId: SessionId) => hasCharacter(
      ctx.sessions.binding(sessionId)?.session.projections.faceOf(SELECTION_KEY).getSnapshot(),
    ),
  }
  ctx.provide('chatProseMode', prose)
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-roleplay-compose: dictionaries')
  const t = ctx.locale.bind(NS)
  const source: InputTriggerSource = {
    trigger: '/',
    name: 'roleplay',
    order: SOURCE_ORDER,
    candidates(_session, { query }) {
      return Promise.resolve(
        MARKS
          .filter(mark => mark.startsWith(query))
          .map(mark => ({
            name: mark,
            description: t(`mark.${mark}.description`),
          })),
      )
    },
    onPick({ candidate }) {
      // A chip rather than literal text: the draft keeps one placeholder the
      // composer draws as a labelled mark, and the model form is produced by
      // the codec at submit — so the marker the log stores is written in one
      // place, and editing the draft around it cannot half-break it.
      return {
        insert: {
          source: 'roleplay',
          ref: candidate.name,
          label: t(`mark.${candidate.name}.label` as RoleplayComposeKey),
          clipboardText: markClipboardText(candidate.name),
        },
      }
    },
    codec: {
      clipboardText: markClipboardText,
      serialize: ref => Promise.resolve(markModelText(ref)),
    },
  }
  const inputTriggers = ctx.get('inputTriggers') as InputTriggerServiceContract
  ctx.effect(() => inputTriggers.registerSource(source), 'ui-roleplay-compose: marks source')
}
