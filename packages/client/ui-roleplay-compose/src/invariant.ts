/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-client-ui-roleplay-compose`.
 * @module @deepseek-ai/dsh-client-ui-roleplay-compose/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-client-ui-roleplay-compose'

/** Cordis companion plugin name. */
export const name = 'client-ui-roleplay-compose-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: this plugin owns no event stream and no mutable data.
 * It provides one constant rendering variant, and whether the chat view honors
 * it is asserted by that package's own render tests.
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
