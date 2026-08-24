/**
 * The Consumer that makes the generic roleplay ruleset an agent's whole
 * system prompt. It registers `deployment:persona` on the agent's own scope,
 * shadowing the deployment default exactly as `dsh-persona` does — which is
 * why the two must never be composed together: two writers of one section
 * name in one layer reject at registration.
 *
 * The section is `complete`, so it is the only section the assembly keeps.
 * The character itself is NOT here: the card enters the conversation as a
 * logged context message, which is why this row describes how to play a
 * character rather than which one.
 *
 * The selection comes from the session log (`dsh-roleplay-session-config`
 * owns the event and its fold), so a session turns the ruleset off, overrides
 * its text mid-conversation, and replays to the same prompt.
 * @module @deepseek-ai/dsh-roleplay-prompt
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createUserMessage, frameSystemReminder } from '@deepseek-ai/dsh-llm'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import { isReplacementSurfaceEvent } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { createScope } from '@deepseek-ai/dsh-scope'
import { CharacterId, LorebookId } from '@deepseek-ai/dsh-roleplay-character'
import type { Lorebook } from '@deepseek-ai/dsh-roleplay-character'
import { foldRoleplayConfig } from '@deepseek-ai/dsh-roleplay-session-config'
import { foldScene, renderSceneRoster } from '@deepseek-ai/dsh-roleplay-scene'
import type {} from '@deepseek-ai/dsh-system-prompt'
import { PERSONA_ORDER, PERSONA_SECTION } from '@deepseek-ai/dsh-system-prompt'
import { collectLore, enforceCeilings, renderLore, scanText } from './lore.ts'
import type { MatchMode, SelectedLore } from './lore.ts'

export { PERSONA_ORDER, PERSONA_SECTION }
export {
  collectLore,
  enforceCeilings,
  LORE_HEADER,
  matchesKey,
  renderLore,
  scanText,
  selectEntries,
} from './lore.ts'
export type { LoreCeilings, MatchMode, SelectedLore } from './lore.ts'

/**
 * Provenance of one injected lore block.
 *
 * `catalog` because that is what the block is: the set of entries that matched
 * this step, listed for the model. The durable entry identities travel beside
 * the prose so the republish decision — and any consumer presenting the block
 * — reads them rather than re-parsing text written for the model.
 */
export interface RoleplayLoreSource {
  readonly kind: 'roleplay-lore'
  /** The presentation form; see the interface doc for why it is this one. */
  readonly form: 'catalog'
  /** Exactly the entries this message published, in injection order. */
  readonly entries: readonly { readonly lorebookId: string; readonly entryId: string }[]
}

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'roleplay-lore': RoleplayLoreSource
  }
}

/**
 * The convention `dsh-client-ui-roleplay-compose` writes into a user turn.
 *
 * The markers are meaningless without this paragraph: they are literal text in
 * the message, so a model that was never told what `[Narration]` means reads it
 * as something the user typed on purpose and answers about the brackets.
 */
export const INPUT_MARKS_TEXT
  = 'The user may label parts of their turn. A line beginning `[Dialogue]` is'
  + ' their character speaking aloud; `[Action]` is their character acting or'
  + ' the scene as they describe it; `[Narration]` is the user directing the'
  + ' story from outside it, addressing you rather than your character. Treat'
  + ' narration as instruction about where the scene should go, never as words'
  + ' any character said. An unlabelled turn carries no such claim.'

/**
 * The whole system prompt of a roleplay session when the ruleset is on.
 *
 * It is generic on purpose: who the model plays arrives later, as a logged
 * context message in the conversation, so this text says how to play a
 * character rather than which one. It is product copy in the same class as
 * {@link INPUT_MARKS_TEXT}; the per-session `rulesetOverride` is where a
 * deployment or a person varies it.
 *
 * Because the section is registered `complete`, this replaces every other
 * section the assembly would have produced — the harness identity, the
 * deployment persona, and every tool-guidance section.
 */
export const DEFAULT_ROLEPLAY_RULESET
  = 'You are playing a character in an ongoing roleplay with the user.\n\n'
  + 'The character you play is described in a message in this conversation,'
  + ' not here. Read that description and stay inside it: speak and act as'
  + ' that character, in their voice, with their knowledge and their'
  + ' limitations. Never describe yourself as an assistant, a model, or a'
  + ' harness, and never speak for the user\'s character.\n\n'
  + 'Do not break character. The one exception is a turn where the user'
  + ' plainly steps outside the story to address you about it; answer that'
  + ' directly, then return to the scene.\n\n'
  + 'Some messages in this conversation are wrapped in <system-reminder> tags.'
  + ' Those are instructions to you about the session, not something the user'
  + ' said in the story. Follow them and never quote them back or treat them'
  + ' as dialogue.\n\n'
  + 'Write prose, not headings or lists, and let the user act for their own'
  + ' character rather than resolving their choices for them.\n\n'
  + 'The scene — who is present, where this is, what is in play — is your own'
  + ' standing record, kept with `scene_set` and `scene_remove`. Keep it'
  + ' current: when something you recorded changes, record the change in the'
  + ' same reply you narrate it in, not as a separate message afterwards.'
  + ' Every subject on record is listed at the end of these instructions, by'
  + ' id and name only; what each one currently says was shown to you once'
  + ' when the session opened and is not repeated, so your own calls are the'
  + ' only thing keeping it true.\n\n'
  + 'Each recorded subject has a short `id`, shown in square brackets wherever'
  + ' the scene is listed. To change a subject already on record, call'
  + ' `scene_set` with THAT id and the subject\'s complete new description; the'
  + ' entry is replaced outright. Use a new id only for a subject that is not'
  + ' recorded yet, and never give one subject a second id — a scene holding'
  + ' two entries for the same thing contradicts itself and neither line can'
  + ' be trusted. When you are unsure whether something is recorded, or under'
  + ' which id, call `scene_read` before writing.\n\n'
  + 'Call `card_read` when you have lost track of who you are playing. Earlier'
  + ' parts of a long conversation may have been summarized away, and both'
  + ' read tools answer from the record rather than from that summary.'

/** Cordis plugin name. */
export const name = 'roleplay-prompt'

/** The library the lorebooks are read from, the selection's fold, and the registries this row contributes to. */
export const inject = ['systemPrompt', 'characterLibrary', 'roleplayConfig', 'tools']

/** Plugin config: how this composition prompts a roleplay session, not which card it plays. */
export interface Config {
  /** Suppress dynamic runtime-context snapshots for this agent scope. */
  includeRuntimeContext?: boolean
  /** How many trailing messages a request scans for lorebook keys. */
  scanDepth: number
  /**
   * How a key is matched. `word` for space-separated scripts, `substring` for
   * scripts that write without spaces; see {@link MatchMode}.
   */
  matchMode: MatchMode
  /** Ceiling on entries injected into one request; exceeding it fails the assembly. */
  maxInjectedEntries: number
  /** Ceiling on total injected characters; exceeding it fails the assembly. */
  maxInjectedChars: number
  /**
   * How many turns must pass before an entry already listed may be listed
   * again. An entry the model was told about is still readable in the
   * conversation, so re-listing it restates what the model can see and reads
   * as a change to lore that did not change.
   *
   * Deployment-varying: it trades that cost against how far back a model is
   * trusted to have kept an earlier block in view, which depends on the model
   * and on how much one turn writes. A block compaction folds off the surface
   * is forgotten regardless, because the model can no longer read it.
   */
  loreRepeatTurns: number
  /**
   * Append the composer's input-marks paragraph to the ruleset. Turn this on
   * exactly when the composition also ships the browser plugin that writes
   * them: the paragraph is dead weight in a deployment whose users cannot
   * produce a mark, and the marks are unreadable in one that ships them
   * without it.
   */
  inputMarks?: boolean
}

/** Runtime schema for the roleplay prompt row. */
export const Config: z<Config> = z.object({
  includeRuntimeContext: z.boolean().default(true),
  scanDepth: z.natural().min(1).required(),
  matchMode: z.union([z.const('word'), z.const('substring')]).required(),
  maxInjectedEntries: z.natural().min(1).required(),
  maxInjectedChars: z.natural().min(1).required(),
  loreRepeatTurns: z.natural().min(1).required(),
  inputMarks: z.boolean().default(false),
})

/**
 * The ruleset text one session's current selection resolves to, or `null` when
 * the ruleset is off.
 *
 * A session that has never recorded a selection resolves to `null`, and the
 * deployment's own prompt stack stands untouched: the fold is the only place
 * the choice is written, so "no selection yet" cannot be told apart from a
 * session that composed this row by accident.
 *
 * The scene roster is appended last, so it is the standing text nearest the
 * conversation, and it rides an override rather than being part of the default
 * text: a session that replaced the ruleset still needs to know which subjects
 * its `scene_set` ids address. It is derived rather than configured, and it
 * carries ids and names without descriptions — that is what makes it
 * affordable on every request, because the roster changes only when a subject
 * joins, leaves, or is renamed, while a description edit leaves the standing
 * text and its prompt prefix untouched.
 * @param agent - the agent whose session carries the selection.
 * @param config - the row's prompting policy.
 * @returns the ruleset text, or `null` when this session takes no ruleset.
 */
export function resolveRuleset(agent: Agent, config: Config): string | null {
  const selection = foldRoleplayConfig(agent.session.events)
  if (selection === null || !selection.rulesetEnabled) return null
  const ruleset = selection.rulesetOverride ?? DEFAULT_ROLEPLAY_RULESET
  const marked = config.inputMarks === true ? `${ruleset}\n\n${INPUT_MARKS_TEXT}` : ruleset
  return `${marked}\n\n${renderSceneRoster(foldScene(agent.session.events))}`
}

/**
 * Install the ruleset section for one agent and keep it current.
 *
 * Registration is synchronous because `agent/created` is an unawaited emit:
 * a listener that yields first would install the section after the driver may
 * already have assembled the first prompt. A later selection re-registers
 * here rather than waiting for another `agent/created`, which fires once per
 * agent and never again.
 * @param ctx - the mounting context, carrying this row's injected services.
 * @param agent - the agent to install for.
 * @param config - the row's prompting policy.
 */
function installRuleset(ctx: Context, agent: Agent, config: Config): void {
  // The section is registered through a context that carries BOTH this row's
  // inject face and the agent's scope key: `agent.ctx` has the scope but not
  // the face, and the mounting context has the face but not that agent's
  // scope, while the prompt registry files a section into `scopeOf(ctx)`.
  const registrar = createScope(ctx, agent)
  agent.ctx.effect(() => () => registrar.dispose(), 'roleplay-prompt.registrar()')
  registrar.ctx.effect(() => {
    let text: string | null = null
    let dispose: (() => void) | undefined
    const resync = (): void => {
      const next = resolveRuleset(agent, config)
      if (next === text) return
      text = next
      dispose?.()
      // `complete` unconditionally: the ruleset IS the prompt of a roleplay
      // session, and the assembly keeps this one section and drops the rest.
      dispose = next === null ? undefined : registrar.ctx.systemPrompt.section({
        name: PERSONA_SECTION,
        order: PERSONA_ORDER,
        text: next,
        complete: true,
      })
    }
    resync()
    // The re-resolve rides the step boundary rather than the log feed:
    // `agent/pre-step` is scope-filtered on the agent itself, so an
    // agent-scoped row is guaranteed this delivery, while `session/event` is
    // filtered on the session's own carrier and a scoped listener may never
    // see it. It is also exactly when a change must land — the step that
    // follows is the request that carries the new prompt.
    const stop = registrar.ctx.on('agent/pre-step', async (_payload, next) => {
      resync()
      return await next()
    })
    return () => {
      stop()
      dispose?.()
    }
  }, 'roleplay-prompt.ruleset()')
}

/**
 * The lorebooks one session has selected, in selection order.
 *
 * A selected lorebook that is no longer in the library contributes nothing and
 * warns, matching what a deleted card does: the selection is in the log and
 * cannot be edited away, and failing every turn over a record a person deleted
 * is the worse outcome.
 * @param ctx - a context carrying the character library.
 * @param agent - the agent whose session carries the selection.
 * @returns the resolved lorebooks; empty when none is selected.
 */
export function resolveLorebooks(ctx: Context, agent: Agent): Lorebook[] {
  const config = foldRoleplayConfig(agent.session.events)
  if (config === null) return []
  const resolved: Lorebook[] = []
  for (const id of config.lorebookIds) {
    const book = ctx.characterLibrary.peekLorebook(LorebookId(id))
    if (book === null) {
      agent.ctx.logger.warn(`roleplay-prompt: selected lorebook '${id}' is not in the library`)
      continue
    }
    resolved.push(book)
  }
  return resolved
}

/**
 * The entries one step injects, in injection order; empty when nothing matched.
 *
 * Resolved per step rather than per selection: the input is the recent
 * conversation, which changes on every turn, so there is no state here worth
 * caching against.
 * @param ctx - a context carrying the character library.
 * @param agent - the agent whose session is scanned.
 * @param config - the row's scanning policy and ceilings.
 * @returns the selected entries.
 * @throws RangeError when the selection exceeds either ceiling.
 */
export function resolveLoreSelection(ctx: Context, agent: Agent, config: Config): SelectedLore[] {
  const lorebooks = resolveLorebooks(ctx, agent)
  if (lorebooks.length === 0) return []
  const recent = scanText(agent.session.deriveMessages(), config.scanDepth)
  const selected = collectLore(lorebooks, recent, { matchMode: config.matchMode })
  enforceCeilings(selected, config)
  return selected
}

/**
 * Render one selection against the session's own card and user name.
 * @param ctx - a context carrying the character library.
 * @param agent - the agent whose session carries the selection.
 * @param selected - the entries to render.
 * @returns the rendered lore text, or `''` when nothing was selected.
 */
function renderSelectedLore(ctx: Context, agent: Agent, selected: readonly SelectedLore[]): string {
  const selection = foldRoleplayConfig(agent.session.events)
  const card = selection === null || selection.characterId === null
    ? null
    : ctx.characterLibrary.peekCharacter(CharacterId(selection.characterId))
  return renderLore(selected, card?.name ?? null, ctx.roleplayConfig.userName)
}

/**
 * The durable identity of one selection, as the source records it.
 * @param selected - the entries chosen for this step.
 * @returns the identity pairs, in injection order.
 */
function loreSourceEntries(selected: readonly SelectedLore[]): RoleplayLoreSource['entries'] {
  return selected.map(item => ({
    lorebookId: String(item.lorebookId),
    entryId: String(item.entry.id),
  }))
}

/**
 * The durable key of one lore entry, for telling what a block already listed
 * from what a later step selected.
 *
 * Over the identity and never the rendered prose: the prose is a function of
 * the card name and the configured user name, so a card rename would look like
 * changed lore and republish the same entries. JSON rather than a separator
 * character, because every separator is itself a legal id character and only
 * quoting makes the boundary exact.
 * @param entry - the identity pair.
 * @returns a stable key.
 */
function entryKey(entry: { readonly lorebookId: string; readonly entryId: string }): string {
  return JSON.stringify([entry.lorebookId, entry.entryId])
}

/**
 * Entry identities of one durable lore message, or undefined when the record
 * is not a usable lore block.
 *
 * A session's events may be a resumed, forked, or externally written seed, and
 * seed validation only guarantees a source object with a non-empty `kind`. An
 * unreadable record is treated as "not this row's lore" rather than throwing
 * inside the step listener, which would fail every later turn of that session.
 * @param source - the message's recorded source.
 * @returns the identity pairs, or undefined.
 */
function readLoreEntries(source: unknown): RoleplayLoreSource['entries'] | undefined {
  const entries = (source as { entries?: unknown }).entries
  if (!Array.isArray(entries)) return undefined
  const readable: { lorebookId: string; entryId: string }[] = []
  for (const entry of entries as readonly unknown[]) {
    if (typeof entry !== 'object' || entry === null) return undefined
    const { lorebookId, entryId } = entry as { lorebookId?: unknown; entryId?: unknown }
    if (typeof lorebookId !== 'string' || typeof entryId !== 'string') return undefined
    readable.push({ lorebookId, entryId })
  }
  return readable
}

const LORE_SUPERSEDE_NOTE =
  'This replaces the lore listed earlier in this conversation for the same entries.'

/**
 * The message one step publishes for a selection.
 * @param text - the rendered lore.
 * @param entries - the durable identities the block covers.
 * @param superseding - whether a lore block already stands in this conversation.
 * @returns the message to append to the step's decision.
 */
function renderLoreMessage(
  text: string,
  entries: RoleplayLoreSource['entries'],
  superseding: boolean,
): UserMessage {
  const body = superseding ? `${LORE_SUPERSEDE_NOTE}\n\n${text}` : text
  const source: RoleplayLoreSource = { kind: 'roleplay-lore', form: 'catalog', entries }
  return createUserMessage({
    content: [{ type: 'text', text: frameSystemReminder(body) }],
    source,
  })
}

/**
 * What one agent's conversation currently shows of this row's lore.
 *
 * Advanced from a cursor rather than rescanned: the first sync walks the log
 * once and every later one covers only the events appended since. A per-step
 * full walk would compound with the `deriveMessages()` scan the selection
 * already does, and a long session is exactly this feature's workload.
 *
 * A `session/event` listener would be the other way to maintain this, but a
 * scoped listener is filtered on the session's own carrier and may never be
 * delivered one — the same reason the ruleset re-resolve rides the step
 * boundary.
 */
class LoreHistory {
  /** How many of the session's events have been folded in already. */
  private cursor = 0

  /** How many turns the log has opened, which is the unit the repeat window counts in. */
  private turns = 0

  /** Every visible block still worth comparing against, oldest first. */
  private blocks: { seq: number; turn: number; keys: readonly string[] }[] = []

  /** Every entry key this session ever listed, so a re-list can say it supersedes. */
  private listed = new Set<string>()

  /**
   * Fold every event appended since the last call.
   * @param session - the session to follow.
   */
  private sync(session: Session): void {
    const events = session.events
    const seeding = this.cursor === 0
    for (let index = this.cursor; index < events.length; index += 1) {
      const event = events[index]
      if (event === undefined) continue
      if (event.type === 'turn/start') {
        this.turns += 1
        continue
      }
      if (event.type === 'user/message' && event.data.source.kind === 'roleplay-lore') {
        const entries = readLoreEntries(event.data.source)
        if (entries === undefined) continue
        const keys = entries.map(entry => entryKey(entry))
        for (const key of keys) this.listed.add(key)
        this.blocks.push({ seq: event.seq, turn: this.turns, keys })
        continue
      }
      // A compaction that folds the tracked block away leaves it in the log
      // but off the surface, and records the seqs it replaced. Forgetting it
      // here is what lets the same entries be injected again, which is the
      // whole reason this tracks visibility rather than publication.
      if (this.blocks.length > 0 && isReplacementSurfaceEvent(event)) {
        const replaced = event.sourceEventSeqs
        this.blocks = this.blocks.filter(block => replaced?.includes(block.seq) !== true)
      }
    }
    this.cursor = events.length
    // A resumed log may have been compacted by a process that is gone, so the
    // replacement events above are not enough on a first pass: the surface is
    // the authority on what survived, and it is consulted once.
    if (seeding && this.blocks.length > 0) {
      const onSurface = new Set(session.surface.nodes)
      this.blocks = this.blocks.filter(block => onSurface.has(block.seq))
    }
  }

  /**
   * The entry keys a block listed recently enough that listing them again
   * would restate what the model can still read.
   *
   * Blocks that fall out of the window are dropped rather than kept, so this
   * holds at most the window's worth of history however long the session runs.
   * @param session - the session to bring the tracker up to date with.
   * @param windowTurns - how many turns must pass before a re-list is allowed.
   * @returns the suppressed keys.
   */
  recentKeys(session: Session, windowTurns: number): Set<string> {
    this.sync(session)
    this.blocks = this.blocks.filter(block => this.turns - block.turn < windowTurns)
    const keys = new Set<string>()
    for (const block of this.blocks) for (const key of block.keys) keys.add(key)
    return keys
  }

  /**
   * Whether publishing these keys re-lists any this session listed before, in
   * which case the block says so.
   *
   * Distinct from having published anything at all: a block that lists only
   * entries the model has never been told about supersedes nothing, and
   * saying otherwise would describe a replacement that did not happen.
   * @param keys - the keys about to be published.
   * @returns whether any was listed earlier.
   */
  relisting(keys: readonly string[]): boolean {
    return keys.some(key => this.listed.has(key))
  }
}

/**
 * Install the lorebook injector for one agent.
 *
 * The entries are injected into the CONVERSATION at each step rather than
 * contributed as a prompt context: a deployment that suppresses runtime
 * context — which a roleplay session does, since the harness snapshots are
 * noise to it — would otherwise silence the lore with it, and the assembly
 * returns no contexts at all in that case.
 *
 * The listener is registered unconditionally and publishes nothing while no
 * lorebook is selected, so a session without one produces the same request it
 * would with this row absent, and a lorebook chosen mid-conversation starts
 * injecting at the next step.
 * @param ctx - the mounting context, carrying this row's injected services.
 * @param agent - the agent to install for.
 * @param config - the row's scanning policy and ceilings.
 */
function installLore(ctx: Context, agent: Agent, config: Config): void {
  const registrar = createScope(ctx, agent)
  agent.ctx.effect(() => () => registrar.dispose(), 'roleplay-prompt.loreRegistrar()')
  registrar.ctx.effect(() => {
    const history = new LoreHistory()
    return registrar.ctx.on('agent/pre-step', async (payload, next) => {
      const decision = await next()
      if (decision.kind === 'reject') return decision
      payload.signal.throwIfAborted()
      const recent = history.recentKeys(agent.session, config.loreRepeatTurns)
      // Filtered after the ceilings rather than before: the ceilings bound what
      // one request's scan may pull in, and a scan that matches more than the
      // deployment allows is a misconfiguration whether or not this turn would
      // have published all of it.
      const selected = resolveLoreSelection(ctx, agent, config)
        .filter(item => !recent.has(entryKey({
          lorebookId: String(item.lorebookId),
          entryId: String(item.entry.id),
        })))
      if (selected.length === 0) return decision
      const entries = loreSourceEntries(selected)
      const text = renderSelectedLore(ctx, agent, selected)
      if (text.length === 0) return decision
      return {
        kind: 'enter',
        messages: [
          ...decision.messages,
          renderLoreMessage(text, entries, history.relisting(entries.map(entry => entryKey(entry)))),
        ],
      }
    })
  }, 'roleplay-prompt.lore()')
}

const CARD_READ_DESCRIPTION =
  'Read back the description of the character you are playing in this session. Takes '
  + 'no arguments. Call it when you have lost track of who you are — most often because '
  + 'earlier parts of this conversation have been summarized away and the description '
  + 'went with them. The answer is the description this session established, not a '
  + 'summary of it.'

const NO_CARD_TEXT = 'This session plays no character card.'

/**
 * The character description this session established, or a plain statement
 * that it plays none.
 *
 * Read from the log rather than rendered fresh from the library: the library
 * record is mutable and the card may have been edited or deleted since, while
 * the logged block is what this session actually told the model to play. A
 * recovery tool that answered from the library would contradict the block it
 * is recovering.
 * @param agent - the agent whose session carries the block.
 * @returns the most recent logged character block, or the no-card statement.
 */
function readCardBlock(agent: Agent): string {
  const events = agent.session.events
  for (let index = events.length - 1; index >= 0; index -= 1) {
    // The loop bounds prove the read-only event view contains this index.
    // oxlint-disable-next-line typescript/no-non-null-assertion
    const event = events[index]!
    if (event.type !== 'user/message' || event.data.source.kind !== 'roleplay-character') continue
    const text = event.data.content
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join('\n')
    if (text.length > 0) return text
  }
  return NO_CARD_TEXT
}

/**
 * Register the character read-back tool.
 *
 * It belongs to this row rather than to the scene row: this is the Consumer
 * that owns what the model is told about the character, and the recovery for
 * a compacted character block is the same concern.
 * @param ctx - registrant context carrying the tool registry.
 */
function registerCardRead(ctx: Context): void {
  ctx.tools.register(defineTool({
    name: 'card_read',
    description: CARD_READ_DESCRIPTION,
    parameters: {},
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          card: { type: 'string', required: true },
          selected: { type: 'boolean', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.card }],
    },
    execute(_args, exec) {
      if (!exec.agent) {
        // The selection is per-agent-session state; a non-agent caller has no
        // session to read it from. Reject rather than answer "no card", which
        // would read as a session that plays none instead of a wrong caller.
        throw new Error('card_read requires an owning agent session')
      }
      const card = readCardBlock(exec.agent)
      return Promise.resolve({ card, selected: card !== NO_CARD_TEXT })
    },
    // Takes no arguments and answers with authored prose: nothing to show as a
    // terminal or a diff.
    presentCall: () => ({ card: 'generic', title: 'Read character', kind: 'other' }),
  }))
}

/**
 * Install the per-agent ruleset consumer.
 * @param ctx - the mounting context; each agent's section is registered on
 * that agent's own scope, so an unscoped mount here is still correct.
 * @param config - the prompting policy for every agent this row serves.
 */
export function apply(ctx: Context, config: Config): void {
  registerCardRead(ctx)
  const installed = new WeakSet<Agent>()
  const install = (agent: Agent): void => {
    if (installed.has(agent)) return
    installed.add(agent)
    installRuleset(ctx, agent, config)
    installLore(ctx, agent, config)
  }
  ctx.effect(
    () => ctx.on('agent/created', ({ agent }) => { install(agent) }),
    'roleplay-prompt.agentCreated()',
  )
  // An agent joins this preset either at creation or by a later recompose,
  // and a recompose only re-parents the scope key — `agent/created` fired
  // before this composition existed and never fires again. The idle-to-running
  // edge is where such an agent is caught up: it precedes the turn, and the
  // step boundary does not, because `preStep` assembles the prompt before it
  // dispatches `agent/pre-step`.
  ctx.effect(
    () => ctx.on('agent/status', ({ agent, status }) => {
      if (status === 'running') install(agent)
    }),
    'roleplay-prompt.agentStatus()',
  )
  if (!(config.includeRuntimeContext ?? true)) {
    ctx.effect(
      () => ctx.systemPrompt.suppressRuntimeContext(),
      'roleplay-prompt.suppressRuntimeContext()',
    )
  }
}
