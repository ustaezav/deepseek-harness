/**
 * Durable scene state for roleplay sessions: the `scene` projection unit over
 * the per-entry `scene/set` and `scene/remove` log events, the two model-facing
 * tools that write them, and the tool that reads the current fold back.
 *
 * The scene is NOT a prompt section. It enters a session's conversation once,
 * as a logged context message the selection service appends, and stays current
 * because the model's own tool calls are already in that conversation. The
 * state itself is immune to compaction — `scene/set` and `scene/remove` are
 * not surface events, so no summary can shadow them — which is what makes
 * `scene_read` exact whatever compaction did to the transcript.
 *
 * The opening-scene seeder is exported as a pure function rather than run
 * here: the session's selection service owns the one append path for a card
 * choice, and seeding belongs on that path.
 * @module @deepseek-ai/dsh-roleplay-scene
 */

import type { Context } from '@deepseek-ai/cordis'
import schemastery from '@deepseek-ai/schemastery'
import { z } from 'zod'
import type { ZodType } from 'zod'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import { createUserMessage, frameSystemReminder } from '@deepseek-ai/dsh-llm'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
// Type-only: resolves ctx.sessionProjections for the optional unit child.
import type {} from '@deepseek-ai/dsh-session-projection'
import { SceneEntryId } from './brand.ts'
import { renderScene, renderSceneContext } from './render.ts'
import type { SceneEntry } from './types.ts'

// The `scene/*` and `scene` declarations live in src/types.ts (their one
// home); this re-export projects the type face onto the package root AND
// keeps the module edge in the emitted index.d.ts, so aggregate programs
// consuming the declarations still receive both merges.
export type * from './types.ts'
export { SceneEntryId } from './brand.ts'
export { renderScene, renderSceneContext, renderSceneRoster } from './render.ts'
export { reseedEvents, seedEvents } from './seed.ts'

/** Cordis plugin name. */
export const name = 'roleplay-scene'

/** The registry the three model-facing tools contribute to. */
export const inject = ['tools']

/**
 * Provenance of a scene block one session logs into its conversation.
 *
 * `snapshot` because that is what the block is: the scene as it stood at one
 * moment, not a standing instruction. A consumer presenting it may say so
 * without parsing the prose the frame carries for the model.
 */
export interface RoleplaySceneSource {
  readonly kind: 'roleplay-scene'
  /** The presentation form; see the interface doc for why it is this one. */
  readonly form: 'snapshot'
  /** Marks a block that writes over a scene an earlier block described. */
  readonly replaces?: true
}

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'roleplay-scene': RoleplaySceneSource
  }
}

/** The `type` values the tool description names; any other non-empty string is accepted too. */
const COMMON_TYPES = ['character', 'location', 'outfit', 'pose', 'prop', 'mood'] as const

/** Plugin config: how much scene a deployment allows, and how hard it nudges. */
export interface Config {
  /**
   * Ceiling on entries in one session's scene. Deployment-varying: it trades
   * how much standing state a long roleplay may carry against the tokens that
   * state costs when the model reads it back. A call that would exceed it is
   * rejected with the ceiling named, never silently dropped.
   */
  maxEntries: number
  /**
   * Assistant-reply counts, since the last scene write, at which the model is
   * reminded that the scene is its own to maintain.
   *
   * The scene enters the conversation ONCE, so in a long session the
   * instruction to keep it current scrolls out of the model's attention long
   * before the scene stops changing, and the state silently goes stale. Each
   * threshold fires one reminder; the streak resets on any scene write, so a
   * model that complies is never nagged and one that does not is nudged a
   * bounded number of times rather than on every step.
   *
   * Deployment-varying: it trades staleness against both tokens and the
   * history every reminder permanently adds. An empty list turns the reminders
   * off, which suits a deployment whose sessions are short enough that the
   * opening block is still in view.
   */
  staleReminderReplies?: number[]
  /**
   * End the agent's turn after a scene write the model already narrated,
   * instead of taking another step.
   *
   * True suits an interactive roleplay, where one user message should draw one
   * reply: a scene write confirms and nothing more, so a further step only
   * produces a second unprompted reply. False suits an automation that drives
   * the loop itself and wants the write folded into a longer run.
   */
  endTurnAfterWrite?: boolean
}

/** Runtime schema for the scene row. */
export const Config: schemastery<Config> = schemastery.object({
  maxEntries: schemastery.natural().min(1).required(),
  staleReminderReplies: schemastery.array(schemastery.natural().min(1)).default([4, 9, 18]),
  endTurnAfterWrite: schemastery.boolean().default(true),
})

/**
 * Wire payload schema of the `scene` projection (the whole sorted scene).
 * Zod infers a transformed branded field structurally, so it cannot name the
 * public interface even though every branded output is created below.
 */
export const sceneEntrySchema = z.object({
  id: z.string().min(1).transform(value => SceneEntryId(value)),
  type: z.string().min(1),
  name: z.string(),
  description: z.string(),
}) as unknown as ZodType<SceneEntry>

const sceneProjectionSchema: ZodType<SceneEntry[]> = z.array(sceneEntrySchema)

/**
 * Total order over scene entries: `type`, then `name`, then `id`. Code-unit
 * comparison rather than `localeCompare`, so the rendered order is a property
 * of the log alone and not of the host's locale.
 * @param left - the earlier entry in the current arrangement.
 * @param right - the later entry in the current arrangement.
 * @returns negative, zero, or positive per the `Array.prototype.sort` contract.
 */
function compareEntries(left: SceneEntry, right: SceneEntry): number {
  if (left.type !== right.type) return left.type < right.type ? -1 : 1
  if (left.name !== right.name) return left.name < right.name ? -1 : 1
  if (left.id === right.id) return 0
  return left.id < right.id ? -1 : 1
}

/**
 * Fold one committed event into the scene. Insertion order is the state's own
 * arrangement; {@link foldScene} imposes the rendering order, so a replaced
 * entry keeps its slot and produces no spurious reordering.
 * @param state - the scene covering all prior events.
 * @param event - the next committed session event.
 * @returns the next scene, or the same reference when nothing changed.
 */
function applyEvent(state: SceneEntry[], event: SessionEvent): SceneEntry[] {
  if (event.type === 'scene/set') {
    const { entry } = event.data
    const index = state.findIndex(existing => existing.id === entry.id)
    if (index === -1) return [...state, entry]
    const next = [...state]
    next[index] = entry
    return next
  }
  if (event.type === 'scene/remove') {
    const { id } = event.data
    const next = state.filter(existing => existing.id !== id)
    return next.length === state.length ? state : next
  }
  return state
}

/**
 * The scene one log folds to, in rendering order. The same fold the
 * projection publishes, exported because the tools, the prompt block, and the
 * seeder all need it from a plain event list and none of them may depend on
 * the optional projection seam.
 * @param events - the session's committed events, in log order.
 * @returns the current scene, sorted by `type`, then `name`, then `id`.
 */
export function foldScene(events: readonly SessionEvent[]): SceneEntry[] {
  let state: SceneEntry[] = []
  for (const event of events) state = applyEvent(state, event)
  return state.sort(compareEntries)
}

/**
 * Reject a `{{` group in scene text, so both writers of a scene agree on what
 * a scene entry may contain.
 *
 * The selection service rejects the same group in a card's authored opening
 * scene, where it is load-bearing: that text is macro-expanded and a survivor
 * means the card asked for something nothing supplies. A model writing scene
 * text through this tool must be held to the same vocabulary, or one writer
 * would accept entries the other refuses and the same log would be valid or
 * not depending on who wrote it.
 * @param value - one model-supplied field.
 * @param field - the field name, used in the failure message.
 */
function rejectPromptBraces(value: string, field: string): void {
  if (value.includes('{{')) {
    throw new Error(
      `invalid scene entry: \`${field}\` must not contain "{{" (write plain prose; the braces are reserved for prompt variables)`,
    )
  }
}

/**
 * Validate the value constraints the ParameterSchemaSpec cannot express and
 * build the canonical entry: trimmed non-empty `id`, `type`, and `name`.
 * @param raw - the model-supplied entry, already schema-checked.
 * @returns the canonical entry.
 */
function toEntry(raw: { id: string; type: string; name: string; description: string }): SceneEntry {
  const id = raw.id.trim()
  const type = raw.type.trim()
  const name = raw.name.trim()
  if (id.length === 0) throw new Error('invalid scene entry: `id` must be a non-empty string')
  if (type.length === 0) throw new Error('invalid scene entry: `type` must be a non-empty string')
  if (name.length === 0) throw new Error('invalid scene entry: `name` must be a non-empty string')
  rejectPromptBraces(type, 'type')
  rejectPromptBraces(name, 'name')
  rejectPromptBraces(raw.description, 'description')
  return { id: SceneEntryId(id), type, name, description: raw.description }
}

const SET_DESCRIPTION_HEAD =
  'Record one subject of the current scene: who is present, where the scene is set, '
  + 'what a character is wearing, how they are posed, what props are in play, the mood. '
  + 'Call it when a subject reaches a state that should still be true several messages '
  + 'from now; do not call it for a passing action. Common `type` values: '
  + `${COMMON_TYPES.join(', ')}; any other short lowercase word is accepted. `

const SET_DESCRIPTION_TAIL =
  'UPDATING vs ADDING is decided entirely by `id`. Every subject already on record '
  + 'is listed with its id in square brackets, both in the scene block shown when the '
  + 'session opened and in every `scene_read` answer. To change one of those subjects, '
  + 'pass THAT EXACT id; the entry is REPLACED outright, so send its whole current '
  + '`description` rather than only what changed. Use a new id only for a subject that '
  + 'is not on record yet. Never record the same subject under a second id — that '
  + 'leaves the scene contradicting itself with no way to tell which entry is current. '
  + 'The scene is not repeated to you on every request: it was shown once when the '
  + 'session opened, and your own calls since then are the record. If you are unsure '
  + 'whether a subject is already recorded, or under which id, call `scene_read` '
  + 'BEFORE calling this.'

/** The model-facing `scene_set` description. */
const SET_DESCRIPTION = SET_DESCRIPTION_HEAD + SET_DESCRIPTION_TAIL

const READ_DESCRIPTION =
  'Read the current scene back: every subject on record, each listed with the `id` '
  + '`scene_set` needs to update it. Takes no arguments. Call it when you have lost '
  + 'track of what is established or under which id — after a long stretch of '
  + 'conversation, or when earlier parts of this conversation have been summarized '
  + 'away — and before recording a subject you are not certain is new. The answer is '
  + 'the scene itself, not a summary of it.'

const REMOVE_DESCRIPTION =
  'Remove one scene entry by its `id`. Removal is explicit: nothing expires an entry on '
  + 'its own, so remove a subject when it leaves the scene — a character exits, a prop is '
  + 'gone for good. A subject that merely changed is updated with `scene_set` instead, '
  + 'reusing its id. An id that is not in the current scene is rejected.'

/**
 * Register the `scene` projection unit when the session-projection seam is
 * composed. Headless assemblies without the seam stay unaffected.
 * @param ctx - registrant context.
 */
function registerProjection(ctx: Context): void {
  ctx.inject(['sessionProjections'], (projectionCtx) => {
    projectionCtx.sessionProjections.register<'scene', SceneEntry[]>({
      key: 'scene',
      stateSchema: sceneProjectionSchema,
      init: () => [],
      apply: applyEvent,
      wire: { viewSchema: sceneProjectionSchema, view: state => [...state].sort(compareEntries) },
      stateVersion: 0,
    })
  })
}

/**
 * Whether the model has already spoken in the turn this call belongs to.
 *
 * Only an `assistant/message` appended after the last `turn/start` counts. A
 * seeded greeting sits inside an earlier, closed turn, so it must not be read
 * as this turn's reply — concluding on it would end a turn the model never
 * answered.
 * @param session - the session the call belongs to.
 * @returns whether this turn already carries model prose.
 */
function turnAlreadySpoke(session: Session): boolean {
  const events = session.events
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event === undefined) continue
    if (event.type === 'turn/start') return false
    if (event.type !== 'assistant/message') continue
    const spoken = event.data.message.content
      .some(block => block.type === 'text' && block.text.trim().length > 0)
    if (spoken) return true
  }
  return false
}

/**
 * End the turn after a scene write the model already narrated.
 *
 * A scene write answers nothing: its result is a confirmation, not material to
 * reason over. Without this the loop takes another step, the model reads
 * `Updated scene entry ...`, and — having nothing to do with it — writes a
 * SECOND reply the user never prompted, so one user turn produces two.
 *
 * Conditional on the model having spoken this turn: a write that arrives
 * before any prose (answering the staleness reminder, or bookkeeping ahead of
 * the reply) must leave the turn open, or the user gets a turn with no reply
 * at all. The read tools never conclude — they are called precisely to use
 * their answer.
 * @param exec - the running execution, carrying the owning agent.
 * @param endTurnAfterWrite - the deployment's choice.
 */
function concludeAfterWrite(exec: ToolRunContext, endTurnAfterWrite: boolean): void {
  if (!endTurnAfterWrite || !exec.agent) return
  if (turnAlreadySpoke(exec.agent.session)) exec.concludeTurn()
}

/**
 * Register the three model-facing scene tools.
 * @param ctx - registrant context carrying the tool registry.
 * @param config - the deployment's scene policy.
 */
function registerTools(ctx: Context, config: Config): void {
  ctx.tools.register(defineTool({
    name: 'scene_set',
    description: SET_DESCRIPTION,
    parameters: {
      id: {
        type: 'string',
        required: true,
        description: 'Stable identity of the subject. Reuse it to update that subject; a new id adds one.',
      },
      type: {
        type: 'string',
        required: true,
        description: `What kind of subject this is, e.g. ${COMMON_TYPES.join(', ')}.`,
      },
      name: { type: 'string', required: true, description: 'Short label for the subject, e.g. the character or place name.' },
      description: {
        type: 'string',
        required: true,
        description: 'The subject\'s complete current state, in prose. Replaces any previous description.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          entry: {
            type: 'object',
            required: true,
            additionalProperties: false,
            properties: {
              id: { type: 'string', required: true },
              type: { type: 'string', required: true },
              name: { type: 'string', required: true },
              description: { type: 'string', required: true },
            },
          },
          created: { type: 'boolean', required: true },
          entries: { type: 'integer', required: true },
        },
      },
      // The id is echoed back because it is the handle every later update
      // needs; a result that named only the subject would leave the model
      // guessing it and adding a duplicate instead of editing this entry.
      render: (_args, value) => [{
        type: 'text',
        text: `${value.created ? 'Added' : 'Updated'} scene entry [${value.entry.id}] "${value.entry.name}" (${value.entries} in scene).`,
      }],
    },
    execute(args, exec) {
      const entry = toEntry(args)
      if (!exec.agent) {
        // The scene is per-agent-session state; a non-agent caller (no owning
        // session) has nowhere to write it. Reject rather than silently no-op.
        throw new Error('scene_set requires an owning agent session')
      }
      const scene = foldScene(exec.agent.session.events)
      const created = !scene.some(existing => existing.id === entry.id)
      if (created && scene.length >= config.maxEntries) {
        throw new Error(
          `scene is full: at most ${config.maxEntries} entries (remove one with scene_remove before adding another)`,
        )
      }
      exec.agent.session.append('scene/set', { entry })
      concludeAfterWrite(exec, config.endTurnAfterWrite ?? true)
      return Promise.resolve({
        entry: { id: String(entry.id), type: entry.type, name: entry.name, description: entry.description },
        created,
        entries: created ? scene.length + 1 : scene.length,
      })
    },
    presentCall: args => ({
      card: 'generic',
      title: `Scene: ${args.name}`,
      kind: 'other',
      rawInput: args.description,
    }),
  }))

  ctx.tools.register(defineTool({
    name: 'scene_remove',
    description: REMOVE_DESCRIPTION,
    parameters: {
      id: { type: 'string', required: true, description: 'Identity of the entry to remove.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', required: true },
          name: { type: 'string', required: true },
          entries: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: `Removed scene entry [${value.id}] "${value.name}" (${value.entries} left in scene).`,
      }],
    },
    execute(args, exec) {
      const id = SceneEntryId(args.id.trim())
      if (!exec.agent) {
        throw new Error('scene_remove requires an owning agent session')
      }
      const scene = foldScene(exec.agent.session.events)
      const existing = scene.find(entry => entry.id === id)
      // The projection tolerates an unknown id so a replayed log never
      // diverges; the tool rejects one, because a model removing something
      // that is not there has lost track of the scene and needs to be told.
      if (existing === undefined) {
        throw new Error(`no scene entry with id ${JSON.stringify(args.id)}`)
      }
      exec.agent.session.append('scene/remove', { id, type: existing.type, name: existing.name })
      concludeAfterWrite(exec, config.endTurnAfterWrite ?? true)
      return Promise.resolve({ id: String(id), name: existing.name, entries: scene.length - 1 })
    },
    presentCall: args => ({ card: 'generic', title: 'Remove scene entry', kind: 'other', rawInput: args.id }),
  }))

  ctx.tools.register(defineTool({
    name: 'scene_read',
    description: READ_DESCRIPTION,
    parameters: {},
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          scene: { type: 'string', required: true },
          entries: { type: 'integer', required: true },
        },
      },
      // The rendered scene verbatim, so the model reads one vocabulary whether
      // the scene arrived as the injected block or as this tool's answer.
      render: (_args, value) => [{ type: 'text', text: value.scene }],
    },
    execute(_args, exec) {
      if (!exec.agent) {
        // The scene is per-agent-session state; a non-agent caller has no
        // session to read it from. Reject rather than answer an empty scene,
        // which would read as "nothing is established" instead of "wrong caller".
        throw new Error('scene_read requires an owning agent session')
      }
      const scene = foldScene(exec.agent.session.events)
      return Promise.resolve({
        scene: renderSceneContext(scene, false),
        entries: scene.length,
      })
    },
    // Takes no arguments and answers with a list: nothing to show as a
    // terminal or a diff.
    presentCall: () => ({ card: 'generic', title: 'Read scene', kind: 'other' }),
  }))
}

/**
 * The `{kind:'plugin'}` source stamped on every staleness reminder. The label
 * is load-bearing: an unlabelled context renders as a user prompt in derived
 * history, and the model would read its own nudge as something the user said.
 */
const REMINDER_PLUGIN = 'roleplay-scene'

/**
 * Whether this session's scene is in play, how many assistant replies stand
 * between the last time it was stated and the end of the log, and how many
 * reminders have already fired for that streak.
 *
 * Advanced from a cursor rather than rescanned, so no step walks the whole log
 * twice. A scene write and an injected scene block both restate the scene and
 * so reset the counters: a model that complied is not nagged, one that was
 * just shown the whole scene is not told it is stale, and the next streak
 * starts its escalation over.
 */
class SceneStaleness {
  /** How many of the session's events have been folded in already. */
  private cursor = 0

  /**
   * Whether the scene has ever entered this session — a block introduced it,
   * or the model wrote to it. A session that selected only lorebooks gets no
   * block, and nagging it about a device it was never given would spend
   * context pressing a model to invent state nothing asked it to keep.
   */
  private engaged = false

  /** Assistant replies since the scene was last written or stated. */
  private replies = 0

  /** Thresholds already fired for the current streak. */
  private fired = 0

  /**
   * Fold every event appended since the last call.
   * @param session - the session to follow.
   */
  private sync(session: Session): void {
    const events = session.events
    for (let index = this.cursor; index < events.length; index += 1) {
      const event = events[index]
      if (event === undefined) continue
      if (event.type === 'scene/set' || event.type === 'scene/remove'
        || (event.type === 'user/message' && event.data.source.kind === 'roleplay-scene')) {
        this.engaged = true
        this.replies = 0
        this.fired = 0
        continue
      }
      if (event.type === 'assistant/message') this.replies += 1
    }
    this.cursor = events.length
  }

  /**
   * Whether this step should carry a reminder, consuming the threshold it
   * crossed so the same one never fires twice in a streak.
   * @param session - the session to bring the tracker up to date with.
   * @param thresholds - the configured reply counts, in the order given.
   * @returns the replies since the scene was last stated when a reminder is
   * due, else null.
   */
  due(session: Session, thresholds: readonly number[]): number | null {
    this.sync(session)
    if (!this.engaged) return null
    // Crossed thresholds are counted, not matched: a step that appends several
    // replies at once must not skip the reminder it jumped over.
    const crossed = thresholds.filter(threshold => this.replies >= threshold).length
    if (crossed <= this.fired) return null
    this.fired = crossed
    return this.replies
  }
}

/**
 * The reminder text for one stale streak.
 *
 * It carries the current scene rather than only naming the tools, because the
 * ids are what an update needs and they were last shown when the session
 * opened. It also states plainly that no call is needed when nothing changed:
 * a nudge the model answers reflexively would add a second entry for a subject
 * already on record, which is the failure the ids exist to prevent.
 * @param entries - the scene as it currently stands.
 * @param replies - assistant replies since the scene was last stated.
 * @returns the framed reminder body.
 */
function staleReminder(entries: readonly SceneEntry[], replies: number): string {
  const head = `You have not updated the scene in ${replies} replies.`
  const rule = entries.length === 0
    ? 'Nothing is on record yet. If the exchange has established who is present, '
      + 'where this is, or what is in play, record it now with `scene_set`, giving '
      + 'each subject a short stable id.'
    : 'If anything you have narrated since then changed one of the subjects below, '
      + 'call `scene_set` NOW with that subject\'s existing id in brackets and its '
      + 'complete new description. Do not give a subject already listed a second id. '
      + 'If a subject has left the scene entirely, call `scene_remove`. If nothing '
      + 'recorded has actually changed, make no call and simply continue.'
  const scene = renderScene(entries)
  return scene.length === 0 ? `${head}\n\n${rule}` : `${head}\n\n${rule}\n\n${scene}`
}

/**
 * Remind a model whose scene has gone stale that the scene is its to maintain.
 *
 * The scene block is injected once and then scrolls away, so in a long session
 * nothing stands near the point of action to say the state must be kept
 * current. It speaks only once the scene is in play — a session that selected
 * no character card is never given a block and is not told to keep a record it
 * was never asked for. This is advisory and never vetoes: it delegates first,
 * then folds a reminder onto whatever decision came back.
 * @param ctx - registrant context.
 * @param thresholds - the configured reply counts.
 */
function registerStaleReminder(ctx: Context, thresholds: readonly number[]): void {
  const tracked = new WeakMap<Agent, SceneStaleness>()
  ctx.on('agent/pre-step', async ({ agent }, next): Promise<PreStepDecision> => {
    const decision = await next()
    if (decision.kind === 'reject') return decision
    let staleness = tracked.get(agent)
    if (staleness === undefined) {
      staleness = new SceneStaleness()
      tracked.set(agent, staleness)
    }
    const replies = staleness.due(agent.session, thresholds)
    if (replies === null) return decision
    const scene = foldScene(agent.session.events)
    return {
      kind: 'enter',
      messages: [...decision.messages, createUserMessage({
        content: [{ type: 'text', text: frameSystemReminder(staleReminder(scene, replies)) }],
        source: {
          kind: 'plugin',
          plugin: REMINDER_PLUGIN,
          form: 'notice',
          summary: `scene stale for ${replies} replies`,
        },
      })],
    }
  })
}

/**
 * Register the scene projection, the three model-facing tools, and the
 * staleness reminder.
 * @param ctx - registrant context.
 * @param config - the deployment's scene policy.
 */
export function apply(ctx: Context, config: Config): void {
  registerProjection(ctx)
  registerTools(ctx, config)
  const thresholds = config.staleReminderReplies ?? []
  if (thresholds.length > 0) registerStaleReminder(ctx, thresholds)
}
