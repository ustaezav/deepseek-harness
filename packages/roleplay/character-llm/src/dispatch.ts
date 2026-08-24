/**
 * The bounded auxiliary generation both of this package's services dispatch
 * through, and the two helpers that decide what it routes on and how it fails.
 *
 * Shared rather than duplicated because the two calls differ only in what they
 * send and what they name themselves; every failure this module raises is
 * prefixed with the caller's own operation name, so a person reading an error
 * is never told a feature they did not invoke has failed.
 * @module @deepseek-ai/dsh-roleplay-character-llm/src/dispatch
 */

import { Context } from '@deepseek-ai/cordis'
import { BlockAssembler } from '@deepseek-ai/dsh-llm'
import type { FinishReason, GenerateOptions, Message } from '@deepseek-ai/dsh-llm'
import { deadline } from '@deepseek-ai/dsh-timeout'
import type { Session } from '@deepseek-ai/dsh-session'
// Type-only: resolves ctx.agentDefaultModel for the route's last arm.
import type {} from '@deepseek-ai/dsh-agent-default-model'
import type { MemoryExtractRoute } from './route.ts'

/** The auxiliary call purposes this package dispatches under. */
export type AuxiliaryPurpose = NonNullable<GenerateOptions['purpose']>

/** What one auxiliary call is allowed to spend and what it calls itself. */
export interface AuxiliaryCall {
  /**
   * Auxiliary generation output-token cap. Absent sends no cap at all, leaving
   * the provider's own ceiling as the only limit.
   */
  maxOutputTokens?: number
  /** End-to-end auxiliary request deadline in milliseconds. */
  timeoutMs: number
  /** Capability-owned timeout reason code; each service owns its own. */
  timeoutCode: string
  /** The call purpose the LLM seam records. */
  purpose: AuxiliaryPurpose
  /** Prefix every failure this call raises; each caller names its own operation. */
  operation: string
}

/**
 * Translate a terminal finish reason into an auxiliary-call failure.
 * @param finish - the assembler's terminal finish reason.
 * @param operation - the operation name to prefix a raised failure with.
 * @returns the failure to throw, or `undefined` when the call completed.
 */
export function finishError(finish: FinishReason, operation: string): Error | undefined {
  switch (finish.kind) {
    case 'stop':
      return undefined
    case 'error':
    case 'aborted': {
      const error = new Error(finish.failure.message) as Error & { code?: string }
      error.code = finish.failure.code
      return error
    }
    case 'max-tokens':
      return new Error(`${operation}: the reply reached the output-token ceiling and is incomplete`)
    case 'tool-calls':
      return new Error(`${operation}: the extraction model unexpectedly requested a tool`)
    default:
      return new Error(`${operation}: unsupported finish reason "${String((finish as { kind?: unknown }).kind)}"`)
  }
}

/**
 * The route this session's last request actually used.
 * @param session - the live session.
 * @returns the route, or `undefined` before the session has routed anything.
 */
export function routedRoute(session: Session): MemoryExtractRoute | undefined {
  const config = session.requestHeader()?.config
  if (config === undefined) return undefined
  return { provider: config.provider, model: config.model }
}

/**
 * The model a new Agent in this deployment would use.
 *
 * Read through `ctx.get` rather than injected: a deployment that mounts no
 * default-model service still runs these calls, it just has one fewer arm to
 * resolve a route from, and making it a hard dependency would refuse to apply
 * the plugin at all.
 * @param ctx - Host context.
 * @returns the default route, or `undefined` when no default-model service is mounted.
 */
export function defaultRoute(ctx: Context): MemoryExtractRoute | undefined {
  const selection = ctx.get('agentDefaultModel')?.currentSelection()
  if (selection === undefined) return undefined
  return { provider: selection.provider, model: selection.model }
}

/**
 * Run one auxiliary call under an end-to-end deadline and return its text.
 * @param ctx - Host context carrying the LLM seam.
 * @param session - the session the call is attributed to.
 * @param route - the resolved auxiliary route.
 * @param messages - the exact message list, as already recorded in the log.
 * @param call - what this call may spend and what it names itself.
 * @returns the model's whole text output.
 * @throws Error carrying the caller's timeout code, or the provider's failure.
 */
export async function dispatchAuxiliary(
  ctx: Context,
  session: Session,
  route: MemoryExtractRoute,
  messages: readonly Message[],
  call: AuxiliaryCall,
): Promise<string> {
  using callDeadline = deadline(undefined, call.timeoutMs, call.timeoutCode)
  const options: GenerateOptions = {
    provider: route.provider,
    model: route.model,
    messages: [...messages],
    // Omitted rather than sent as a sentinel: a provider reads "no maxTokens"
    // as its own ceiling, and no number this side could pick means that.
    ...call.maxOutputTokens === undefined ? {} : { maxTokens: call.maxOutputTokens },
    sessionId: session.id,
    purpose: call.purpose,
    signal: callDeadline.signal,
  }
  const assembler = new BlockAssembler()
  for await (const chunk of ctx.llm.stream(options)) {
    callDeadline.signal.throwIfAborted()
    assembler.push(chunk)
  }
  callDeadline.signal.throwIfAborted()
  const error = finishError(assembler.finish, call.operation)
  if (error !== undefined) throw error
  return assembler.blocks()
    .filter((block): block is Extract<ReturnType<BlockAssembler['blocks']>[number], { type: 'text' }> =>
      block.type === 'text')
    .map(block => block.text)
    .join('')
}
