/** Package-owned invariant companion. @module @deepseek-ai/dsh-roleplay-prompt/invariant */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-roleplay-prompt'

/** Cordis companion plugin name. */
export const name = 'roleplay-prompt-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: this package owns one effect-scoped section
 * registration and no mutable state. The prompt registry already rejects a
 * second writer of `deployment:persona` in the same layer, which is the only
 * relationship this package could otherwise assert.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
