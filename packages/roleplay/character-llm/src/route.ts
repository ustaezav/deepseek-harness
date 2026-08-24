/**
 * Auxiliary-route resolution for both of this package's calls, as a pure
 * function of the configured pair and the fallback routes the caller offers.
 * Separate from the services so the precedence and the failure message are
 * testable without a live session.
 * @module @deepseek-ai/dsh-roleplay-character-llm/src/route
 */

/** One resolved auxiliary model route. */
export interface MemoryExtractRoute {
  /** Registered provider route. */
  provider: string
  /** Provider-owned model id. */
  model: string
}

/** How one caller names itself when no route resolves. */
export interface RouteFailure {
  /** The operation name the failure is prefixed with. */
  operation: string
  /** What the person should do about it, naming the row that is at fault. */
  remedy: string
}

/**
 * Resolve the route one auxiliary call dispatches on.
 *
 * An explicit configured pair wins, then the first candidate that resolves.
 * Callers order their own candidates: the session's own last route before the
 * deployment default, so a call about a session that has already spoken runs
 * where that session was speaking, and only a session that has not falls back
 * to whatever a new Agent would use.
 *
 * The failure text is the caller's because what a person should do about it
 * differs per operation.
 * @param configured - the row's explicit pair; either field may be absent or
 * explicitly `undefined`, which a cordis.yml env expression produces.
 * @param candidates - fallback routes in precedence order; `undefined` entries are skipped.
 * @param failure - how the calling operation names itself and its remedy.
 * @returns the route to dispatch on.
 * @throws Error carrying the caller's remedy when nothing resolves.
 */
export function resolveRoute(
  configured: { provider?: string | undefined; model?: string | undefined },
  candidates: readonly (MemoryExtractRoute | undefined)[],
  failure: RouteFailure,
): MemoryExtractRoute {
  const { provider, model } = configured
  if (provider !== undefined && provider.length > 0 && model !== undefined && model.length > 0) {
    return { provider, model }
  }
  const resolved = candidates.find(candidate => candidate !== undefined)
  if (resolved !== undefined) return resolved
  throw new Error(`${failure.operation}: no provider/model available for the call; ${failure.remedy}`)
}
