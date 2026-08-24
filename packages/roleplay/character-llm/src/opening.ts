/**
 * Composition of one session's opening: a greeting the character speaks and
 * the scene the session starts in, built from the card, what the character
 * remembers, and an optional instruction the person typed.
 *
 * It writes NOTHING. The only thing it appends is the log-only
 * `roleplay/opening-request` record of the request it is about to dispatch,
 * appended before the dispatch so a failed call still leaves the request
 * reconstructable. What a person accepts is recorded by the selection
 * service's append path, not here.
 * @module @deepseek-ai/dsh-roleplay-character-llm/opening
 */

import { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import type { ZodType } from 'zod'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Message } from '@deepseek-ai/dsh-llm'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
import { CharacterId, expandCardMacros, renderCardPrompt } from '@deepseek-ai/dsh-roleplay-character'
import type { CharacterCard, InjectableMemory, SessionOpening } from '@deepseek-ai/dsh-roleplay-character'
import type { Session } from '@deepseek-ai/dsh-session'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
// Type-only: resolves ctx.roleplayConfig for userName.
import type {} from '@deepseek-ai/dsh-roleplay-session-config'
import { defaultRoute, dispatchAuxiliary, routedRoute } from './dispatch.ts'
import { INSTRUCTION_HEADING, OPENING_DIRECTIVE, renderMemoryBrief } from './opening-prompt.ts'
import { OPENING_OPERATION, parseOpening } from './parse-opening.ts'
import { resolveRoute } from './route.ts'
import type {} from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    characterOpeningCompose: CharacterOpeningComposeService
  }
}

/** Cordis plugin name for the opening-compose row. */
export const name = 'roleplay-opening-compose'

/** Capability-owned timeout reason code for the auxiliary opening-compose request. */
export const OPENING_COMPOSE_TIMEOUT_CODE = 'ROLEPLAY_OPENING_COMPOSE_TIMEOUT'

/** Plugin config: how this deployment runs the auxiliary opening-compose call. */
export interface Config {
  /**
   * Explicit auxiliary provider route; must be set together with
   * {@link Config.model}. Omitted, the call runs on the route this session
   * last used, and failing that on the deployment's default model — the same
   * model a new Agent would pick. Pinning the pair here is for a deployment
   * that wants composition on a cheaper model than its conversations.
   */
  provider?: string
  /** Explicit auxiliary model id; must be set together with {@link Config.provider}. */
  model?: string
  /**
   * Auxiliary generation output-token cap. Omit to send no cap, leaving the
   * provider's own ceiling as the only limit on how long an opening may run.
   */
  maxOutputTokens?: number
  /** End-to-end auxiliary request deadline in milliseconds. */
  timeoutMs: number
  /** Maximum scene entries one composed opening may carry. */
  maxSceneEntries: number
  /** Maximum characters of instruction a person may send with one request. */
  maxInstructionChars: number
}

/** Runtime schema for the opening-compose row. */
export const Config: ZodType<Config> = z.object({
  provider: z.string().min(1).optional(),
  model: z.string().min(1).optional(),
  maxOutputTokens: z.number().int().min(1).optional(),
  timeoutMs: z.number().int().min(1).max(MAX_TIMER_DELAY_MS),
  maxSceneEntries: z.number().int().min(1),
  maxInstructionChars: z.number().int().min(1),
}).refine(
  config => (config.provider === undefined) === (config.model === undefined),
  { message: 'roleplay-opening-compose: provider and model must be supplied together' },
) as unknown as ZodType<Config>

/**
 * One user-triggered composition path over the character library: build an
 * opening, return it, and leave every durable surface as it was.
 */
export class CharacterOpeningComposeService extends TypertRemoteService {
  static inject = ['llm', 'characterLibrary', 'roleplayConfig']

  /**
   * @param ctx - Host context carrying the LLM seam, the library, and the selection service.
   * @param config - the row's auxiliary-call policy.
   */
  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'characterOpeningCompose')
  }

  /**
   * Compose one opening for a card the person has chosen but not yet recorded.
   *
   * The character is a parameter rather than a read of the session's
   * selection: the whole point is to compose before anything is recorded, so
   * at this moment the session names no card.
   * @param session - the live session, resolved from the caller's session id.
   * @param characterId - the card the opening is for.
   * @param instruction - what the person asked the opening to be, when they asked for anything.
   * @returns the composed opening, carrying its character and the route that produced it.
   * @throws Error when the session already holds a turn, the card is not in the
   * library, the instruction exceeds its ceiling, no route resolves, or the
   * model reply does not validate.
   */
  @Remote('compose')
  async compose(session: Session, characterId: string, instruction?: string): Promise<SessionOpening> {
    this.refuseOnceUnderWay(session)
    const card = this.requireCard(characterId)
    const typed = this.boundedInstruction(instruction)
    const route = resolveRoute(
      { provider: this.config.provider, model: this.config.model },
      [routedRoute(session), defaultRoute(this.ctx)],
      {
        operation: OPENING_OPERATION,
        remedy: 'set provider and model together on the opening-compose row, '
          + 'or configure a default model for this deployment',
      },
    )
    const messages: Message[] = [
      createUserMessage({
        content: [{ type: 'text', text: this.request(card, typed) }],
        source: { kind: 'plugin', plugin: 'dsh-roleplay-character-llm' },
      }),
    ]
    session.append('roleplay/opening-request', {
      characterId: String(card.id),
      route,
      messages,
      ...this.config.maxOutputTokens === undefined
        ? {}
        : { maxTokens: this.config.maxOutputTokens },
    })
    const reply = await dispatchAuxiliary(this.ctx, session, route, messages, {
      ...this.config.maxOutputTokens === undefined
        ? {}
        : { maxOutputTokens: this.config.maxOutputTokens },
      timeoutMs: this.config.timeoutMs,
      timeoutCode: OPENING_COMPOSE_TIMEOUT_CODE,
      purpose: 'roleplay-opening-compose',
      operation: OPENING_OPERATION,
    })
    const parsed = parseOpening(reply, {
      characterName: card.name,
      userName: this.ctx.roleplayConfig.userName,
    }, { maxSceneEntries: this.config.maxSceneEntries })
    return {
      characterId: card.id,
      greeting: parsed.greeting,
      scene: parsed.scene,
      origin: { kind: 'composed', provider: route.provider, model: route.model },
    }
  }

  /**
   * The one message this call sends: the card, what it remembers, what the
   * person asked for, and the directive.
   *
   * No system prompt and no replayed conversation. The session has sent
   * nothing, so unlike the extraction call there is no prior request for this
   * one to be a prefix of and no provider cache to align to; leaving the
   * conversation out is the correct assembly here, not a missing optimisation.
   * @param card - the card the opening is for.
   * @param instruction - the person's instruction, already bounded, or `null`.
   * @returns the message text.
   */
  private request(card: CharacterCard, instruction: string | null): string {
    const userName = this.ctx.roleplayConfig.userName
    return [
      renderCardPrompt(card, userName),
      renderMemoryBrief(this.composableMemories(card, userName)),
      instruction === null ? '' : `${INSTRUCTION_HEADING}\n${instruction}`,
      OPENING_DIRECTIVE,
    ].filter(section => section.length > 0).join('\n\n')
  }

  /**
   * The memories this call composes from: the character's own, minus the audit
   * records, macro-expanded.
   *
   * `card-edit` records are filtered for the reason the injected block filters
   * them — the model composing an opening should know what happened, not how
   * the card was edited since.
   * @param card - the card whose memories to read.
   * @param userName - the display name `{{user}}` stands for.
   * @returns the memories to send, in the library's stable order.
   */
  private composableMemories(card: CharacterCard, userName: string): InjectableMemory[] {
    return this.ctx.characterLibrary
      .peekMemories(card.id)
      .filter((memory): memory is InjectableMemory => memory.kind !== 'card-edit')
      .map(memory => ({
        ...memory,
        title: expandCardMacros(memory.title, card.name, userName),
        content: expandCardMacros(memory.content, card.name, userName),
      }))
  }

  /**
   * The person's instruction, or `null` when they typed nothing.
   * @param instruction - what the caller supplied.
   * @returns the trimmed instruction, or null.
   * @throws RangeError when the instruction exceeds the configured ceiling.
   */
  private boundedInstruction(instruction: string | undefined): string | null {
    const typed = instruction?.trim() ?? ''
    if (typed.length === 0) return null
    if (typed.length > this.config.maxInstructionChars) {
      throw new RangeError(
        `${OPENING_OPERATION}: maxInstructionChars is ${this.config.maxInstructionChars} `
        + `but the instruction is ${typed.length} characters`,
      )
    }
    return typed
  }

  /**
   * Refuse before spending anything once this session is under way.
   *
   * A greeting only ever opens a conversation, and the selection service
   * rejects a supplied opening on a session that holds a turn. Checking the
   * same condition first — before a route is resolved and before a model call
   * is made — means a picker whose client state went stale costs a person a
   * rejection rather than a full round trip they then cannot use.
   * @param session - the live session.
   * @throws Error naming the condition when the session already holds a turn.
   */
  private refuseOnceUnderWay(session: Session): void {
    if (!session.events.some(event => event.type === 'turn/start')) return
    throw new Error(
      `${OPENING_OPERATION}: this session is already under way, and a greeting only ever opens a `
      + 'conversation; start a new session to open one with a composed greeting',
    )
  }

  /**
   * The card the opening is for, or a failure naming the id nothing resolves.
   * @param id - the character id the panel chose.
   * @returns the stored card.
   */
  private requireCard(id: string): CharacterCard {
    const card = this.ctx.characterLibrary.peekCharacter(CharacterId(id))
    if (card === null) {
      throw new Error(`${OPENING_OPERATION}: no character card '${id}' in the library`)
    }
    return card
  }
}

export default CharacterOpeningComposeService
