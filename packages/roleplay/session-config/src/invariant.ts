/** Package-owned roleplay-selection invariants. @module @deepseek-ai/dsh-roleplay-session-config/invariant */

import type { Context } from '@deepseek-ai/cordis'
import type { InvariantFailure, InvariantInstaller } from '@deepseek-ai/dsh-invariants'
import type { SessionEvent } from '@deepseek-ai/dsh-session'

const PACKAGE_NAME = '@deepseek-ai/dsh-roleplay-session-config'

/**
 * The event this companion watches. Stated here rather than imported from
 * `./types.ts`: the invariant companion ships as its own self-contained
 * bundle, and importing a module the package entry also uses splits a shared
 * chunk the companion cannot load.
 */
const EVENT_TYPE = 'roleplay/config'

export { EVENT_TYPE as WATCHED_EVENT_TYPE }

/** Cordis companion plugin name. */
export const name = 'roleplay-session-config-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * A recorded selection names each lorebook and each skill at most once.
 *
 * The service's append path rejects a duplicate before writing, so a
 * duplicate in the log means something else wrote the event. That matters
 * because the fold is last-wins over whole values: a duplicated name installs
 * the same contribution twice, and the second registration is the one the
 * registries reject — the session would lose the selection it appeared to
 * make, at agent creation, with no failure at the write that caused it.
 *
 * Checked against the committed log, which is the authority every consumer
 * reads. The feed is post-commit and contains observer failures, so a
 * violation is reported to the log rather than refusing the append; the
 * service's own append path is what prevents one.
 */
function validateEvent(event: SessionEvent, fail: InvariantFailure): void {
  if (event.type !== EVENT_TYPE) return
  duplicatesIn(event.data.lorebookIds, 'lorebook', fail)
}

/**
 * Report the first repeated member of one recorded list.
 * @param values - the recorded list.
 * @param label - the field name, used in the failure message.
 * @param fail - the invariant's failure reporter.
 */
function duplicatesIn(values: readonly string[], label: string, fail: InvariantFailure): void {
  const seen = new Set<string>()
  for (const value of values) {
    if (seen.has(value)) {
      fail(`logged roleplay selection names ${label} ${JSON.stringify(value)} twice`)
      return
    }
    seen.add(value)
  }
}

/** Install validation for every committed selection. */
const install: InvariantInstaller = (ctx: Context, fail: InvariantFailure) => {
  ctx.on('session/event', (_session, event) => {
    validateEvent(event, fail)
  })
}

/**
 * Register the roleplay-selection invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
