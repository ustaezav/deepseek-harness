/** Package-owned character-library invariants. @module @deepseek-ai/dsh-roleplay-character/invariant */

import type { Context } from '@deepseek-ai/cordis'
import type { InvariantFailure, InvariantInstaller } from '@deepseek-ai/dsh-invariants'
import type { DomainChanged } from '@deepseek-ai/dsh-storage-domain'

const PACKAGE_NAME = '@deepseek-ai/dsh-roleplay-character'

/**
 * The domain this companion watches. Stated here rather than imported from
 * `./spec.ts`: the invariant companion ships as its own self-contained bundle,
 * and importing a module the package entry also uses splits a shared chunk the
 * companion cannot load. `domainNameMatchesSpec` in the package tests keeps
 * this literal and the spec from drifting apart.
 */
const DOMAIN = 'roleplay'

export { DOMAIN as WATCHED_DOMAIN }

/** Cordis companion plugin name. */
export const name = 'roleplay-character-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * Every library record is addressed by its own id: the store writes each
 * record under `record.id`, and every read path — the browser editor, the
 * session's card resolution, an export — starts from a listing and then
 * addresses the record by the id it read there. A row whose key and `id`
 * disagree is therefore listed but unreachable, and it is silent: nothing
 * throws, the record simply never loads.
 *
 * Checked against the authoritative stored data on each durable write, which
 * is the only place the relationship can break.
 */
function validateChange(change: DomainChanged, fail: InvariantFailure): void {
  if (change.domain !== DOMAIN || change.operation !== 'put') return
  const record = change.value
  if (typeof record !== 'object' || record === null) {
    fail(`roleplay ${change.table} record '${change.key}' is not an object`)
  }
  const { id } = record as { id?: unknown }
  if (id !== change.key) {
    fail(
      `roleplay ${change.table} record stored under key '${change.key}' `
      + `carries id ${JSON.stringify(id)}`,
    )
  }
}

/** Install validation for every durable library write. */
const install: InvariantInstaller = (ctx: Context, fail: InvariantFailure) => {
  ctx.on('domain/changed', (change) => {
    validateChange(change, fail)
  })
}

/**
 * Register the character-library invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
