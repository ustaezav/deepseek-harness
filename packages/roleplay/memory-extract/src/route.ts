/**
 * Auxiliary-route resolution for the extraction call, as a pure function of
 * the configured pair and the session's last routed request. Separate from the
 * service so the precedence and the failure message are testable without a
 * live session.
 * @module @deepseek-ai/dsh-roleplay-memory-extract/src/route
 */

/** One resolved auxiliary model route. */
export interface MemoryExtractRoute {
  /** Registered provider route. */
  provider: string
  /** Provider-owned model id. */
  model: string
}

/**
 * Resolve the route one extraction call dispatches on.
 *
 * TWO arms, not three. `summarizeWithLlm` falls back to `agent.options` as a
 * third, which works only because it runs inside the agent loop with a live
 * `Agent` handed to it. This call is a Remote the browser makes BETWEEN turns:
 * it holds durable session data, not a live agent, and resolving one by
 * session id answers `undefined` for exactly that case. Copying the third arm
 * would advertise a fallback that is unreachable here.
 * @param configured - the row's explicit pair, when both fields are set.
 * @param routed - the route the session's last request actually used.
 * @returns the route to dispatch on.
 * @throws Error naming both remedies when neither arm resolves.
 */
export function resolveRoute(
  configured: Partial<MemoryExtractRoute>,
  routed: MemoryExtractRoute | undefined,
): MemoryExtractRoute {
  const { provider, model } = configured
  if (provider !== undefined && provider.length > 0 && model !== undefined && model.length > 0) {
    return { provider, model }
  }
  if (routed !== undefined) return routed
  throw new Error(
    'roleplay-memory-extract: no provider/model available for the extraction call; '
    + 'set provider and model together on the memory-extract row, '
    + 'or send one message in this session first so it has a routed request to reuse',
  )
}
