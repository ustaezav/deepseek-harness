/** Package-owned memory-extraction invariants. @module @deepseek-ai/dsh-roleplay-memory-extract/invariant */

import type { Context } from '@deepseek-ai/cordis'
import type { InvariantFailure, InvariantInstaller } from '@deepseek-ai/dsh-invariants'
import type { DomainChanged } from '@deepseek-ai/dsh-storage-domain'

const PACKAGE_NAME = '@deepseek-ai/dsh-roleplay-memory-extract'

/**
 * The domain and table this companion watches. Stated here rather than
 * imported from the library's spec: the invariant companion ships as its own
 * self-contained bundle, and importing a module a package entry also uses
 * splits a shared chunk the companion cannot load.
 */
const DOMAIN = 'roleplay'

/** The record set carrying the audit records this companion validates. */
const TABLE = 'memories'

export { DOMAIN as WATCHED_DOMAIN, TABLE as WATCHED_TABLE }

/** Cordis companion plugin name. */
export const name = 'roleplay-memory-extract-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * A stored `card-edit` record names a change, never a no-op.
 *
 * The record exists so a card edit is reversible by hand: `before` is the text
 * the edit replaced. One whose `before` equals its `after` names nothing and
 * silently destroys the only durable trace of what the field used to say — the
 * exact failure the apply path's retry handling exists to prevent. The apply
 * path is this table's only writer of the kind, so a violation reaching the
 * durable feed means something else wrote it.
 *
 * Checked against the authoritative stored data on each durable write, which
 * is the only place the relationship can break.
 * @param change - one post-commit domain write notification.
 * @param fail - the invariant's failure reporter.
 */
function validateChange(change: DomainChanged, fail: InvariantFailure): void {
  if (change.domain !== DOMAIN || change.table !== TABLE || change.operation !== 'put') return
  const record = change.value as { kind?: unknown; field?: unknown; before?: unknown; after?: unknown }
  if (record.kind !== 'card-edit' || record.before !== record.after) return
  fail(
    `roleplay card-edit memory '${change.key}' records field ${JSON.stringify(record.field)} `
    + 'with an identical before and after, so the prior text is unrecoverable',
  )
}

/** Install validation for every durable memory write. */
const install: InvariantInstaller = (ctx: Context, fail: InvariantFailure) => {
  ctx.on('domain/changed', (change) => {
    validateChange(change, fail)
  })
}

/**
 * Register the memory-extraction invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
