/**
 * The `scene_set`, `scene_remove` and `scene_read` tools, driven through a
 * real `ToolRuntime` on a real `Session`, because the property under test is
 * that a call lands in the log as an event the fold can replay — not that
 * three functions exist. Only the agent wrapper is a stand-in.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { CallId, createAssistantMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import { agentEvents } from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import * as scene from '../src/index.ts'

const signal = new AbortController().signal

/** A parent Agent backed by a real Session — the tools read `agent.session`. */
function agentWithSession(id = 'parent-1'): Agent & { session: Session } {
  const session = Session.create(SessionId(id))
  return { id: SessionId(id), session } as unknown as Agent & { session: Session }
}

async function setup(maxEntries = 40): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(scene, { maxEntries, staleReminderReplies: [] })
  return ctx
}

let calls = 0
function call(ctx: Context, name: string, args: unknown, over: { agent?: Agent | undefined } = {}) {
  const agent = 'agent' in over ? over.agent : agentWithSession()
  return ctx.tools.execute({
    signal,
    callId: CallId(`call-${++calls}`),
    name,
    arguments: args,
    ...agent ? { agent } : {},
  })
}

function entryArgs(over: Partial<Record<'id' | 'type' | 'name' | 'description', string>> = {}) {
  return { id: 'mira', type: 'character', name: 'Mira', description: 'Standing at the rail.', ...over }
}

function text(result: { content: { type: string; text?: string }[] }): string {
  return result.content.filter(block => block.type === 'text').map(block => block.text).join('')
}

describe('scene_set', () => {
  it('appends one scene/set carrying the whole entry', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs(), { agent })
    const appended = agent.session.events.filter(event => event.type === 'scene/set')
    expect(appended).toHaveLength(1)
    expect(appended[0]?.data).toEqual({
      entry: { id: 'mira', type: 'character', name: 'Mira', description: 'Standing at the rail.' },
    })
  })

  it('replaces the entry its id names instead of adding a second', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs(), { agent })
    const result = await call(ctx, 'scene_set', entryArgs({ description: 'Below deck.' }), { agent })
    expect(scene.foldScene(agent.session.events)).toEqual([
      { id: 'mira', type: 'character', name: 'Mira', description: 'Below deck.' },
    ])
    expect(text(result)).toContain('Updated')
  })

  it('trims the identity fields and rejects an empty one', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs({ id: '  mira  ' }), { agent })
    expect(scene.foldScene(agent.session.events)[0]?.id).toBe('mira')
    const blank = await call(ctx, 'scene_set', entryArgs({ name: '   ' }), { agent })
    expect(text(blank)).toContain('`name` must be a non-empty string')
  })

  it('rejects a call past maxEntries, naming the ceiling', async () => {
    const ctx = await setup(2)
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs({ id: 'a', name: 'A' }), { agent })
    await call(ctx, 'scene_set', entryArgs({ id: 'b', name: 'B' }), { agent })
    const rejected = await call(ctx, 'scene_set', entryArgs({ id: 'c', name: 'C' }), { agent })
    expect(text(rejected)).toContain('at most 2 entries')
    expect(scene.foldScene(agent.session.events)).toHaveLength(2)
  })

  it('lets a full scene keep updating the entries it already holds', async () => {
    const ctx = await setup(1)
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs(), { agent })
    await call(ctx, 'scene_set', entryArgs({ description: 'Below deck.' }), { agent })
    expect(scene.foldScene(agent.session.events)[0]?.description).toBe('Below deck.')
  })

  it('rejects a prompt-variable reference in model-written text', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    const rejected = await call(ctx, 'scene_set', entryArgs({ description: 'Waiting for {{user}}.' }), { agent })
    expect(text(rejected)).toContain('must not contain "{{"')
    expect(agent.session.events.filter(event => event.type === 'scene/set')).toHaveLength(0)
  })

  it('rejects a caller with no owning agent session', async () => {
    const ctx = await setup()
    const rejected = await call(ctx, 'scene_set', entryArgs(), { agent: undefined })
    expect(text(rejected)).toContain('requires an owning agent session')
  })
})

describe('scene_remove', () => {
  it('appends the removed entry\'s type and name beside its id', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs(), { agent })
    await call(ctx, 'scene_remove', { id: 'mira' }, { agent })
    const removed = agent.session.events.filter(event => event.type === 'scene/remove')
    expect(removed[0]?.data).toEqual({ id: 'mira', type: 'character', name: 'Mira' })
    expect(scene.foldScene(agent.session.events)).toEqual([])
  })

  it('rejects an id the current scene does not hold', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    const rejected = await call(ctx, 'scene_remove', { id: 'absent' }, { agent })
    expect(text(rejected)).toContain('no scene entry with id "absent"')
    expect(agent.session.events.filter(event => event.type === 'scene/remove')).toHaveLength(0)
  })

  it('rejects a caller with no owning agent session', async () => {
    const ctx = await setup()
    const rejected = await call(ctx, 'scene_remove', { id: 'mira' }, { agent: undefined })
    expect(text(rejected)).toContain('requires an owning agent session')
  })
})

describe('scene_read', () => {
  it('answers the current fold', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs(), { agent })

    const result = await call(ctx, 'scene_read', {}, { agent })

    expect(text(result)).toContain('Mira: Standing at the rail.')
  })

  it('answers an empty scene rather than failing on one', async () => {
    const ctx = await setup()

    // A model that has recorded nothing yet must be told so, not handed an
    // error it would read as the tool being broken.
    expect(text(await call(ctx, 'scene_read', {}))).toContain('The scene is empty.')
  })

  it('carries the id of every entry, which is what scene_set needs to update it', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs(), { agent })

    const answer = text(await call(ctx, 'scene_read', {}, { agent }))

    // The read tool exists so a model that lost track can act on the scene
    // again. Without the id it can only add a duplicate.
    expect(answer).toContain('[mira]')
  })

  it('appends nothing, because reading is not a change to the scene', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs(), { agent })
    const before = agent.session.events.length

    await call(ctx, 'scene_read', {}, { agent })

    expect(agent.session.events).toHaveLength(before)
  })

  it('rejects a call with no owning session', async () => {
    const ctx = await setup()

    expect(text(await call(ctx, 'scene_read', {}, { agent: undefined })))
      .toContain('requires an owning agent session')
  })
})

describe('ending the turn after a write', () => {
  /** Open a turn and speak, which is what a model does before a scene write. */
  function speak(session: Session, text: string): void {
    session.append('turn/start', { turn: 1 })
    session.append('step/start', { turn: 1, step: 1 })
    session.append('assistant/message', {
      turn: 1,
      step: 1,
      message: createAssistantMessage({
        content: [{ type: 'text', text }],
        source: { provider: 'test', model: 'test' },
      }),
    }, { surfaceOp: 'append', sourceEventSeqs: [] })
  }

  it('concludes the turn when the model already narrated', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    speak(agent.session, 'Mira steps back from the rail.')

    // Without this the loop takes another step, the model reads the write
    // confirmation, and — having nothing to do with it — writes a second
    // reply the user never prompted.
    const result = await call(ctx, 'scene_set', entryArgs(), { agent })

    expect(result.concludesTurn).toBe(true)
  })

  it('leaves the turn open when the model has not spoken yet', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    agent.session.append('turn/start', { turn: 1 })
    agent.session.append('step/start', { turn: 1, step: 1 })

    // Bookkeeping ahead of the reply, or an answer to the staleness reminder.
    // Concluding here would end a turn the user never got a reply to.
    const result = await call(ctx, 'scene_set', entryArgs(), { agent })

    expect(result.concludesTurn).toBeUndefined()
  })

  it('does not read a seeded greeting as this turn\'s reply', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    // The greeting sits in its own closed turn, before the user ever spoke.
    speak(agent.session, 'Mira looks up as you step onto the pier.')
    agent.session.append('step/end', { turn: 1, step: 1 })
    agent.session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    agent.session.append('turn/start', { turn: 2 })
    agent.session.append('step/start', { turn: 2, step: 1 })

    const result = await call(ctx, 'scene_set', entryArgs(), { agent })

    expect(result.concludesTurn).toBeUndefined()
  })

  it('concludes after a removal the model already narrated', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs(), { agent })
    speak(agent.session, 'Mira walks off down the pier.')

    const result = await call(ctx, 'scene_remove', { id: 'mira' }, { agent })

    expect(result.concludesTurn).toBe(true)
  })

  it('never concludes on a read, which is called to be acted on', async () => {
    const ctx = await setup()
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs(), { agent })
    speak(agent.session, 'Mira steps back from the rail.')

    expect((await call(ctx, 'scene_read', {}, { agent })).concludesTurn).toBeUndefined()
  })

  it('leaves the turn open for a deployment that drives the loop itself', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(scene, { maxEntries: 40, staleReminderReplies: [], endTurnAfterWrite: false })
    const agent = agentWithSession()
    speak(agent.session, 'Mira steps back from the rail.')

    expect((await call(ctx, 'scene_set', entryArgs(), { agent })).concludesTurn).toBeUndefined()
  })
})

describe('the staleness reminder', () => {
  async function reminderCtx(staleReminderReplies = [2]): Promise<Context> {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    await ctx.plugin(scene, { maxEntries: 40, staleReminderReplies })
    return ctx
  }

  /** Drive one step boundary and return the messages the decision carries. */
  async function step(ctx: Context, agent: Agent): Promise<string[]> {
    const decision = await agentEvents(ctx, agent).waterfall(
      'agent/pre-step',
      { messages: [], turn: 1, step: 1, signal },
      () => Promise.resolve({ kind: 'enter' as const, messages: [] }),
    )
    if (decision.kind !== 'enter') return []
    return decision.messages.flatMap(message => message.content
      .filter(block => block.type === 'text')
      .map(block => block.text))
  }

  /** Append one assistant reply, which is what the staleness counter counts. */
  function reply(session: Session, text: string): void {
    session.append('turn/start', { turn: 1 })
    session.append('step/start', { turn: 1, step: 1 })
    session.append('assistant/message', {
      turn: 1,
      step: 1,
      message: createAssistantMessage({
        content: [{ type: 'text', text }],
        source: { provider: 'test', model: 'test' },
      }),
    }, { surfaceOp: 'append', sourceEventSeqs: [] })
    session.append('step/end', { turn: 1, step: 1 })
    session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
  }

  it('says nothing while the model is still writing the scene', async () => {
    const ctx = await reminderCtx()
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs(), { agent })
    reply(agent.session, 'Mira nods.')

    expect(await step(ctx, agent)).toEqual([])
  })

  it('nudges once the model has narrated past the threshold without recording', async () => {
    const ctx = await reminderCtx()
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs(), { agent })
    reply(agent.session, 'Mira nods.')
    reply(agent.session, 'She steps back from the rail.')

    // The scene block is shown once and scrolls away, so without this the
    // instruction to keep the state current is nowhere near the point of
    // action and the scene silently goes stale.
    const [reminder] = await step(ctx, agent)
    expect(reminder).toContain('not updated the scene')
  })

  it('carries the ids, so the nudge can be acted on without another read', async () => {
    const ctx = await reminderCtx()
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs(), { agent })
    reply(agent.session, 'Mira nods.')
    reply(agent.session, 'She steps back from the rail.')

    const [reminder] = await step(ctx, agent)
    expect(reminder).toContain('[mira]')
  })

  it('tells the model to make no call when nothing recorded changed', async () => {
    const ctx = await reminderCtx()
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs(), { agent })
    reply(agent.session, 'Mira nods.')
    reply(agent.session, 'She steps back from the rail.')

    // A nudge answered reflexively would add a second entry for a subject
    // already on record, which is exactly what the ids exist to prevent.
    const [reminder] = await step(ctx, agent)
    expect(reminder).toContain('make no call')
  })

  it('does not repeat one threshold, so a stubborn model is nudged a bounded number of times', async () => {
    const ctx = await reminderCtx()
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs(), { agent })
    reply(agent.session, 'Mira nods.')
    reply(agent.session, 'She steps back from the rail.')
    expect(await step(ctx, agent)).toHaveLength(1)

    reply(agent.session, 'The fog thickens.')

    expect(await step(ctx, agent)).toEqual([])
  })

  it('re-arms after the model records, so compliance is never nagged', async () => {
    const ctx = await reminderCtx()
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs(), { agent })
    reply(agent.session, 'Mira nods.')
    reply(agent.session, 'She steps back from the rail.')
    expect(await step(ctx, agent)).toHaveLength(1)

    await call(ctx, 'scene_set', entryArgs({ description: 'Back from the rail.' }), { agent })
    reply(agent.session, 'Teo coils rope.')
    expect(await step(ctx, agent)).toEqual([])

    reply(agent.session, 'The tide turns.')

    expect(await step(ctx, agent)).toHaveLength(1)
  })

  /** Append the scene block a card selection logs, which is what introduces the scene. */
  function introduce(session: Session): void {
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: scene.renderSceneContext([], false) }],
      source: { kind: 'roleplay-scene', form: 'snapshot' },
    }), { surfaceOp: 'append' })
  }

  it('says nothing in a session that was never given a scene', async () => {
    const ctx = await reminderCtx()
    const agent = agentWithSession()
    // Selecting only a lorebook plays no card, so no scene block is ever
    // injected. Nudging here would spend context pressing the model to invent
    // state this session never asked it to keep.
    reply(agent.session, 'Mira nods.')
    reply(agent.session, 'She steps back from the rail.')
    reply(agent.session, 'The fog thickens.')

    expect(await step(ctx, agent)).toEqual([])
  })

  it('counts the streak from the block that introduced the scene, not from the session', async () => {
    const ctx = await reminderCtx()
    const agent = agentWithSession()
    reply(agent.session, 'Mira nods.')
    reply(agent.session, 'She steps back from the rail.')
    reply(agent.session, 'The fog thickens.')
    introduce(agent.session)
    reply(agent.session, 'Teo coils rope.')
    // The block states the whole scene, so a session told it is already stale
    // would be contradicting the message right above it.
    expect(await step(ctx, agent)).toEqual([])

    reply(agent.session, 'The tide turns.')

    expect(await step(ctx, agent)).toHaveLength(1)
  })

  it('stays silent for a deployment that configured no thresholds', async () => {
    const ctx = await reminderCtx([])
    const agent = agentWithSession()
    await call(ctx, 'scene_set', entryArgs(), { agent })
    reply(agent.session, 'Mira nods.')
    reply(agent.session, 'She steps back from the rail.')

    expect(await step(ctx, agent)).toEqual([])
  })
})

describe('tool descriptions', () => {
  it('points the model at scene_read, because the scene is not in its prompt', async () => {
    const ctx = await setup()
    const description = ctx.tools.schemas().find(tool => tool.name === 'scene_set')?.description ?? ''

    // The scene is shown once and never repeated, so the only way back to it
    // is the read tool; a description that did not name it would leave a
    // model that lost track with nothing to do.
    expect(description).toContain('scene_read')
    expect(description).toContain('not repeated to you on every request')
  })
})
