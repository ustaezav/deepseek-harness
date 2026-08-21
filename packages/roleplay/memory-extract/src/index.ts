/**
 * User-triggered extraction of durable character memories from a live roleplay
 * session, and the gated apply path that writes what a person accepted.
 *
 * `propose` reads and writes nothing to the library; `apply` writes and
 * proposes nothing. Splitting them is what makes the verify gate possible: a
 * proposal can be discarded in full with the library byte-identical.
 * @module @deepseek-ai/dsh-roleplay-memory-extract
 */

import { createHash, randomUUID } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import type { ZodType } from 'zod'
import { BlockAssembler, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { FinishReason, GenerateOptions, Message } from '@deepseek-ai/dsh-llm'
import { deadline, MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
import { CharacterId, MemoryId } from '@deepseek-ai/dsh-roleplay-character'
import type { CharacterCard, CharacterMemoryInput, EditableCardField } from '@deepseek-ai/dsh-roleplay-character'
import type { Session } from '@deepseek-ai/dsh-session'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
// Type-only: resolves ctx.roleplayConfig for the live selection and userName.
import type {} from '@deepseek-ai/dsh-roleplay-session-config'
import { EXTRACTION_DIRECTIVE } from './prompt.ts'
import { parseProposal } from './parse.ts'
import { resolveRoute } from './route.ts'
import type { MemoryExtractRoute } from './route.ts'
import type {
  AcceptedProposal,
  AppliedProposal,
  MemoryProposal,
} from './types.ts'

// The `roleplay/memory-request` declaration lives in src/types.ts (its one
// home); this re-export projects the type face onto the package root AND keeps
// the module edge in the emitted index.d.ts, so aggregate programs consuming
// the declaration still receive the merge.
export type * from './types.ts'
export { EXTRACTION_DIRECTIVE } from './prompt.ts'
export { parseProposal } from './parse.ts'
export { resolveRoute } from './route.ts'
export type { MemoryExtractRoute } from './route.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    characterMemoryExtract: CharacterMemoryExtractService
  }
}

/** Capability-owned timeout reason code for the auxiliary extraction request. */
export const MEMORY_EXTRACT_TIMEOUT_CODE = 'ROLEPLAY_MEMORY_EXTRACT_TIMEOUT'

/** The three card fields the proposal path may ever write. */
const WHITELIST: readonly EditableCardField[] = ['description', 'personality', 'scenario']

/** Plugin config: how this deployment runs the auxiliary extraction call. */
export interface Config {
  /** Explicit auxiliary provider route; must be set together with {@link Config.model}. */
  provider?: string
  /** Explicit auxiliary model id; must be set together with {@link Config.provider}. */
  model?: string
  /** Auxiliary generation output-token cap. */
  maxOutputTokens: number
  /** End-to-end auxiliary request deadline in milliseconds. */
  timeoutMs: number
  /** Maximum UTF-8 bytes of replayed conversation; oldest messages are dropped first. */
  maxInputBytes: number
  /** Maximum entries the model may return in any one array of its reply. */
  maxProposedEntries: number
}

/** Runtime schema for the extraction row. */
export const Config: ZodType<Config> = z.object({
  provider: z.string().min(1).optional(),
  model: z.string().min(1).optional(),
  maxOutputTokens: z.number().int().min(1),
  timeoutMs: z.number().int().min(1).max(MAX_TIMER_DELAY_MS),
  maxInputBytes: z.number().int().min(1),
  maxProposedEntries: z.number().int().min(1),
}).refine(
  config => (config.provider === undefined) === (config.model === undefined),
  { message: 'roleplay-memory-extract: provider and model must be supplied together' },
) as unknown as ZodType<Config>

/**
 * Translate a terminal finish reason into an auxiliary-call failure.
 * @param finish - the assembler's terminal finish reason.
 * @returns the failure to throw, or `undefined` when the call completed.
 */
function finishError(finish: FinishReason): Error | undefined {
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
      return new Error('roleplay-memory-extract: the proposal reached maxOutputTokens and is incomplete')
    case 'tool-calls':
      return new Error('roleplay-memory-extract: the extraction model unexpectedly requested a tool')
    default:
      return new Error(`roleplay-memory-extract: unsupported finish reason "${String((finish as { kind?: unknown }).kind)}"`)
  }
}

/**
 * The span of derived history belonging to the session's current character.
 *
 * A session can play several characters: a mid-session switch writes a fresh
 * character block. Replaying the whole history would hand the model one
 * character's dialogue while asking it to summarize another, and nothing in
 * the prose reliably marks the seam.
 * @param session - the live session.
 * @returns the character the span belongs to and the messages in it.
 * @throws Error when this session has never logged a character block.
 */
function currentSpan(session: Session): { characterId: string; messages: Message[] } {
  const derived = session.deriveMessages()
  for (let index = derived.length - 1; index >= 0; index -= 1) {
    // The loop bounds prove the array contains this index.
    // oxlint-disable-next-line typescript/no-non-null-assertion
    const message = derived[index]!
    const { source } = message
    if (source.kind !== 'roleplay-character') continue
    return { characterId: source.characterId, messages: derived.slice(index) }
  }
  throw new Error(
    'roleplay-memory-extract: this session has never selected a character card, '
    + 'so there is nothing to remember about one',
  )
}

/**
 * Drop the oldest messages until the replayed span fits the input ceiling.
 *
 * Oldest first because the recent exchange is what a summary is mostly about,
 * and the character block that opens the span is re-derivable from the library.
 * The list this returns is what the request event records, so the log never
 * claims more was sent than was.
 * @param messages - the span, in surface order.
 * @param maxInputBytes - the ceiling.
 * @returns the messages that fit, in surface order.
 */
function withinInputCeiling(messages: readonly Message[], maxInputBytes: number): Message[] {
  const kept = [...messages]
  while (kept.length > 0 && Buffer.byteLength(JSON.stringify(kept), 'utf8') > maxInputBytes) {
    kept.shift()
  }
  return kept
}

/**
 * The id of one card-edit audit record, derived rather than minted.
 *
 * The card write and the memory writes are separate jobs and the domain has no
 * cross-table transaction, so an apply can fail after the card was written. The
 * gate invites a retry, and a retry must land on the SAME audit record rather
 * than filing a second one — which a random id could not do.
 * @param characterId - the card the edit belongs to.
 * @param field - the field the edit wrote.
 * @param after - the text the edit wrote.
 * @returns a stable id for this exact edit.
 */
function auditId(characterId: string, field: EditableCardField, after: string): MemoryId {
  const digest = createHash('sha256').update(after, 'utf8').digest('hex').slice(0, 16)
  return MemoryId(`card-edit:${characterId}:${field}:${digest}`)
}

/**
 * One user-triggered extraction path over the live session and the character
 * library: propose, then write the parts a person accepted.
 */
export class CharacterMemoryExtractService extends TypertRemoteService {
  static inject = ['llm', 'characterLibrary', 'roleplayConfig']

  /**
   * @param ctx - Host context carrying the LLM seam, the library, and the selection service.
   * @param config - the row's auxiliary-call policy.
   */
  constructor(ctx: Context, private readonly config: Config) {
    super(ctx, 'characterMemoryExtract')
  }

  /**
   * Condense this session's current character span into a proposal.
   *
   * Writes NOTHING to the library. The only thing it appends to the session is
   * the log-only `roleplay/memory-request` record of the request it is about
   * to dispatch, appended BEFORE the dispatch so a failed call still leaves the
   * request reconstructable.
   * @param session - the live session, resolved from the caller's session id.
   * @returns the validated proposal, carrying the character it is about.
   * @throws Error when the session plays no card, the span holds no reply to
   * summarize, no route resolves, or the model reply does not validate.
   */
  @Remote('propose')
  async propose(session: Session): Promise<MemoryProposal> {
    const span = currentSpan(session)
    if (!span.messages.some(message => message.role === 'assistant')) {
      throw new Error(
        'roleplay-memory-extract: this character has not spoken in this session yet, '
        + 'so there is nothing to remember',
      )
    }
    const card = this.requireCard(span.characterId)
    const route = resolveRoute(
      { ...this.config.provider === undefined ? {} : { provider: this.config.provider },
        ...this.config.model === undefined ? {} : { model: this.config.model } },
      routedRoute(session),
    )
    const messages: Message[] = [
      ...withinInputCeiling(span.messages, this.config.maxInputBytes),
      createUserMessage({
        content: [{ type: 'text', text: EXTRACTION_DIRECTIVE }],
        source: { kind: 'plugin', plugin: 'dsh-roleplay-memory-extract' },
      }),
    ]
    session.append('roleplay/memory-request', {
      characterId: span.characterId,
      route,
      messages,
      maxTokens: this.config.maxOutputTokens,
    })
    const reply = await this.dispatch(session, route, messages)
    return parseProposal(reply, {
      characterId: span.characterId,
      characterName: card.name,
      userName: this.ctx.roleplayConfig.userName,
      fields: {
        description: card.description,
        personality: card.personality,
        scenario: card.scenario,
      },
    }, { maxProposedEntries: this.config.maxProposedEntries })
  }

  /**
   * Write exactly the parts of one proposal a person accepted.
   *
   * All-or-nothing on validation: a mismatched character or a field outside the
   * whitelist rejects the whole call rather than applying the rest, so the
   * gate's checkbox state and the library's state cannot diverge.
   * @param session - the live session, resolved from the caller's session id.
   * @param accepted - the character the proposal was about and the checked parts.
   * @returns what was written.
   * @throws Error when the accepted character is not the session's current
   * selection, a card edit names a field outside the whitelist, or a retry
   * cannot reconstruct an audit record's prior text.
   * @throws DomainError `missing-key` when the card was deleted since the proposal.
   */
  @Remote('apply')
  async apply(session: Session, accepted: AcceptedProposal): Promise<AppliedProposal> {
    const selected = this.ctx.roleplayConfig.get(session)?.characterId ?? null
    if (selected === null || String(selected) !== String(accepted.characterId)) {
      throw new Error(
        `roleplay-memory-extract: this proposal is about character '${String(accepted.characterId)}' `
        + `but the session now plays '${String(selected)}'; re-run the extraction for the character you are playing`,
      )
    }
    for (const edit of accepted.cardEdits) {
      if (!WHITELIST.includes(edit.field)) {
        throw new Error(
          `roleplay-memory-extract: \`${edit.field}\` is not one of the fields the `
          + `proposal path may write (${WHITELIST.join(', ')})`,
        )
      }
    }
    const characterId = CharacterId(String(accepted.characterId))
    const applied = await this.applyCardEdits(characterId, accepted)
    for (const memory of accepted.memories) {
      await this.ctx.characterLibrary.putMemory({
        id: MemoryId(randomUUID()),
        characterId,
        kind: memory.kind,
        title: memory.title,
        content: memory.content,
      } satisfies CharacterMemoryInput)
    }
    return { memories: accepted.memories.length, cardEdits: applied }
  }

  /**
   * Overlay the accepted card fields and file one audit record per applied field.
   *
   * The audit record's `before` is the value the atomic update superseded and
   * nothing else — never a value the model supplied, never one read in an
   * earlier call. A field that did not change is a retry landing on an already
   * written card: when its audit record is already on file the retry is a
   * no-op, and when it is not, the prior text survives nowhere and the call
   * FAILS rather than filing a record whose `before` equals its `after`.
   * @param characterId - the card to write.
   * @param accepted - the accepted proposal carrying the checked edits.
   * @returns the fields actually written, in apply order.
   */
  private async applyCardEdits(
    characterId: CharacterId,
    accepted: AcceptedProposal,
  ): Promise<EditableCardField[]> {
    if (accepted.cardEdits.length === 0) return []
    const fields = Object.fromEntries(accepted.cardEdits.map(edit => [edit.field, edit.after]))
    const update = await this.ctx.characterLibrary.updateCharacterFields(characterId, fields)
    const applied: EditableCardField[] = []
    for (const edit of accepted.cardEdits) {
      const id = auditId(String(characterId), edit.field, edit.after)
      if (!update.changed.includes(edit.field)) {
        if (this.ctx.characterLibrary.peekMemories(characterId).some(memory => memory.id === id)) continue
        throw new Error(
          `roleplay-memory-extract: \`${edit.field}\` on character '${String(characterId)}' already holds `
          + 'the proposed text but no audit record of the change exists, so the prior text cannot be '
          + 'reconstructed; restore it by hand from the transcript rather than filing an empty edit',
        )
      }
      await this.ctx.characterLibrary.putMemory({
        id,
        characterId,
        kind: 'card-edit',
        field: edit.field,
        before: update.superseded[edit.field],
        after: edit.after,
      } satisfies CharacterMemoryInput)
      applied.push(edit.field)
    }
    return applied
  }

  /**
   * Run the auxiliary call under an end-to-end deadline and return its text.
   * @param session - the session the call is attributed to.
   * @param route - the resolved auxiliary route.
   * @param messages - the exact message list, as already recorded in the log.
   * @returns the model's whole text output.
   * @throws Error carrying the capability-owned timeout code, or the provider's failure.
   */
  private async dispatch(
    session: Session,
    route: MemoryExtractRoute,
    messages: readonly Message[],
  ): Promise<string> {
    using callDeadline = deadline(undefined, this.config.timeoutMs, MEMORY_EXTRACT_TIMEOUT_CODE)
    const options: GenerateOptions = {
      provider: route.provider,
      model: route.model,
      messages: [...messages],
      maxTokens: this.config.maxOutputTokens,
      sessionId: session.id,
      purpose: 'roleplay-memory-extract',
      signal: callDeadline.signal,
    }
    const assembler = new BlockAssembler()
    for await (const chunk of this.ctx.llm.stream(options)) {
      callDeadline.signal.throwIfAborted()
      assembler.push(chunk)
    }
    callDeadline.signal.throwIfAborted()
    const error = finishError(assembler.finish)
    if (error !== undefined) throw error
    return assembler.blocks()
      .filter((block): block is Extract<ReturnType<BlockAssembler['blocks']>[number], { type: 'text' }> =>
        block.type === 'text')
      .map(block => block.text)
      .join('')
  }

  /**
   * The card the current span plays, or a failure naming the id nothing resolves.
   * @param id - the character id the span's block names.
   * @returns the stored card.
   */
  private requireCard(id: string): CharacterCard {
    const card = this.ctx.characterLibrary.peekCharacter(CharacterId(id))
    if (card === null) {
      throw new Error(
        `roleplay-memory-extract: this session plays character '${id}', which is no longer in the library`,
      )
    }
    return card
  }
}

/**
 * The route this session's last request actually used.
 * @param session - the live session.
 * @returns the route, or `undefined` before the session has routed anything.
 */
function routedRoute(session: Session): MemoryExtractRoute | undefined {
  const config = session.requestHeader()?.config
  if (config === undefined) return undefined
  return { provider: config.provider, model: config.model }
}

export default CharacterMemoryExtractService
