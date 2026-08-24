/**
 * What this row contributes: the roleplay ruleset as the agent's ONE prompt
 * section, the mid-session change that lands on the next request, the lorebook
 * entries it injects into the conversation at each step, the character
 * read-back tool, and the collision that keeps it and `dsh-persona` from ever
 * running together.
 */

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createScope } from '@deepseek-ai/dsh-scope'
import AgentRegistry, { agentEvents, Inbox } from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import * as Persona from '@deepseek-ai/dsh-persona'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import { CallId, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { UserMessage } from '@deepseek-ai/dsh-llm'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import CharacterLibraryStore, {
  CharacterId,
  LorebookEntryId,
  LorebookId,
  MemoryId,
} from '@deepseek-ai/dsh-roleplay-character'
import type {
  CharacterCardInput,
  Lorebook,
  LorebookEntry,
} from '@deepseek-ai/dsh-roleplay-character'
import RoleplaySessionConfigService from '@deepseek-ai/dsh-roleplay-session-config'
import type { RoleplayConfig } from '@deepseek-ai/dsh-roleplay-session-config'
import { renderSceneRoster, SceneEntryId } from '@deepseek-ai/dsh-roleplay-scene'
import * as RoleplayPrompt from '../src/index.ts'

const roots: string[] = []
const contexts: Context[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

function cardInput(overrides: Partial<CharacterCardInput> = {}): CharacterCardInput {
  return {
    id: CharacterId('mira'),
    name: 'Mira',
    description: 'A harbour navigator.',
    personality: '',
    scenario: '',
    first_mes: '',
    mes_example: '',
    alternate_greetings: [],
    tags: [],
    creator: '',
    character_version: '1',
    initialScene: [],
    extensions: {},
    ...overrides,
  }
}

/**
 * One whole selection built from plain ids, which is what a test reads best.
 * The Host's own record carries branded ids, so the factory brands them here
 * rather than making every call site say so.
 * @param overrides - the fields this test is about.
 * @returns the whole selection.
 */
function selection(overrides: {
  characterId?: string | null
  lorebookIds?: string[]
  rulesetEnabled?: boolean
  rulesetOverride?: string | null
} = {}): RoleplayConfig {
  return {
    characterId: overrides.characterId == null ? null : CharacterId(overrides.characterId),
    lorebookIds: (overrides.lorebookIds ?? []).map(id => LorebookId(id)),
    rulesetEnabled: overrides.rulesetEnabled ?? true,
    rulesetOverride: overrides.rulesetOverride ?? null,
  }
}

/**
 * The row's config with the scanning fields at values these tests do not vary.
 * They are required config rather than defaults, so every mount must state
 * them even when the test is about the persona.
 * @param overrides - the fields this test is about.
 * @returns a whole config.
 */
function promptConfig(overrides: Partial<RoleplayPrompt.Config> = {}): RoleplayPrompt.Config {
  return {
    scanDepth: 8,
    matchMode: 'word',
    maxInjectedEntries: 8,
    maxInjectedChars: 4000,
    loreRepeatTurns: 10,
    ...overrides,
  }
}

/**
 * One lorebook entry keyed on a word these tests can plant in a message.
 * @param overrides - the fields this test is about.
 * @returns a whole entry.
 */
function loreEntry(overrides: Partial<LorebookEntry> = {}): LorebookEntry {
  return {
    id: LorebookEntryId('e1'),
    keys: ['harbour'],
    content: 'The harbour freezes in winter.',
    enabled: true,
    insertionOrder: 0,
    extensions: {},
    ...overrides,
  }
}

/**
 * One lorebook around the given entries.
 * @param name - the display name, which a ceiling error names.
 * @param entries - the entries it carries.
 * @returns a whole lorebook.
 */
function lorebook(name: string, entries: LorebookEntry[]): Lorebook {
  return { id: LorebookId(name), name, description: '', entries, extensions: {} }
}

interface Bench {
  readonly ctx: Context
  /** Create a live session without publishing an agent over it yet. */
  session(id: string): Session
  /** Publish an agent over a live session, as the registry's own lifecycle does. */
  agent(session: Session): Agent
  /** Choose for one session, exactly as a browser would. */
  choose(agent: Agent, config: RoleplayConfig): void
  /** Drive one step boundary; where a changed selection takes effect. */
  step(agent: Agent): Promise<readonly UserMessage[]>
  /** Add one user message to the history a request scans for lore keys. */
  say(session: Session, text: string): void
}

/** A host composition with the library populated, ready for the row to mount over. */
async function host(cards: CharacterCardInput[] = [cardInput()]): Promise<Bench> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-roleplay-prompt-test-'))
  roots.push(root)
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(SystemPrompt, { persona: 'Deployment default persona.' })
  await ctx.plugin(ToolRuntime, {})
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  await ctx.plugin(SessionStore)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(CharacterLibraryStore)
  await ctx.plugin(RoleplaySessionConfigService, {
    userName: 'Ren',
    maxInjectedMemories: 32,
    maxInjectedChars: 8000,
  })
  for (const card of cards) await ctx.characterLibrary.putCharacter(card)
  return {
    ctx,
    session: id => ctx.sessions.create(SessionId(id)),
    agent(session) {
      const agent = stubAgent(ctx, session)
      ctx.agents.enter(agent, undefined)
      ctx.agents.announce(agent)
      return agent
    },
    choose(agent, config) {
      ctx.roleplayConfig.set(agent.session, config)
    },
    say(session, text) {
      session.append('user/message', createUserMessage({
        content: [{ type: 'text', text }],
        source: { kind: 'user' },
      }), { surfaceOp: 'append' })
    },
    async step(agent) {
      const decision = await agentEvents(ctx, agent).waterfall(
        'agent/pre-step',
        { messages: [], turn: 1, step: 1, signal: new AbortController().signal },
        () => Promise.resolve({ kind: 'enter' as const, messages: [] }),
      )
      return decision.kind === 'enter' ? decision.messages : []
    },
  }
}

/**
 * The smallest agent the registry accepts over a live session. The agent is
 * its own scope key, exactly as the loop builds it, so an agent-scoped
 * registration and a scoped assembly address the same layer.
 */
function stubAgent(ctx: Context, session: Session): Agent {
  const agent = {
    id: session.id,
    options: {},
    session,
    inbox: new Inbox(session, { inserted: () => {}, discarded: () => {}, claimed: () => {} }),
    status: 'idle',
    ctx,
    send: () => {},
    followup: () => {},
    steer: () => ({ outcome: Promise.resolve({ status: 'rejected' as const }) }),
    inject: () => {},
    cancel: () => {},
    runMaintenance: (task: (signal: AbortSignal) => unknown) => task(new AbortController().signal),
    whenIdle: () => Promise.resolve(),
  }
  // The scope key must be the agent itself, so the agent is built first and
  // then given the context created under its own key.
  return Object.assign(agent, { ctx: createScope(ctx, agent).ctx }) as Agent
}

/** The prompt text one agent sees under the persona section name. */
async function personaText(bench: Bench, agent?: Agent): Promise<string | undefined> {
  const assembly = await bench.ctx.systemPrompt
    .assemble(agent === undefined ? {} : { scope: agent })
  return assembly.sections.find(section => section.name === 'deployment:persona')?.text
}

/**
 * The lore one step publishes into the conversation, or `undefined` when it
 * publishes none. Read off the step decision rather than the assembly, because
 * lore is a conversation message now and never a prompt context.
 */
async function loreText(bench: Bench, agent: Agent): Promise<string | undefined> {
  const messages = await bench.step(agent)
  const lore = messages.find(message => message.source.kind === 'roleplay-lore')
  if (lore === undefined) return undefined
  return lore.content.filter(block => block.type === 'text').map(block => block.text).join('\n')
}

/** Section names of one agent's assembly, in assembled order. */
/**
 * The whole standing text a session whose scene is still empty resolves to.
 *
 * The roster is appended to every resolved ruleset, so a test about WHICH
 * ruleset was chosen states the choice and lets this carry the rest.
 * @param ruleset - the ruleset the session should have resolved to.
 * @returns the persona section's expected text.
 */
function standing(ruleset: string): string {
  return `${ruleset}\n\n${renderSceneRoster([])}`
}

/**
 * Put one subject on a session's scene, the way a `scene_set` call does.
 * @param session - the session to record into.
 * @param id - the subject's stable identity.
 * @param type - the subject's kind.
 * @param name - the subject's short label.
 * @param description - the subject's current state.
 */
function record(session: Session, id: string, type: string, name: string, description: string): void {
  session.append('scene/set', { entry: { id: SceneEntryId(id), type, name, description } })
}

async function sectionNames(bench: Bench, agent: Agent): Promise<string[]> {
  const assembly = await bench.ctx.systemPrompt.assemble({ scope: agent })
  return assembly.sections.map(section => section.name)
}

describe('roleplay-prompt', () => {
  it('leaves the deployment prompt stack alone until a session records a selection', async () => {
    const bench = await host()
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const agent = bench.agent(bench.session('s1'))

    expect(await personaText(bench, agent)).toBe('Deployment default persona.')
    expect(await sectionNames(bench, agent)).toContain('harness:identity')
  })

  it('makes the ruleset the one section of this agent, leaving others the default', async () => {
    const bench = await host()
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const chosen = bench.agent(bench.session('s1'))
    const other = bench.agent(bench.session('s2'))
    bench.choose(chosen, selection({ characterId: 'mira' }))
    await bench.step(chosen)

    // One section, and it is the ruleset: `complete` drops every other
    // section the assembly would have produced.
    expect(await sectionNames(bench, chosen)).toEqual(['deployment:persona'])
    expect(await personaText(bench, chosen)).toBe(standing(RoleplayPrompt.DEFAULT_ROLEPLAY_RULESET))
    expect(await personaText(bench, other)).toBe('Deployment default persona.')
    expect(await personaText(bench)).toBe('Deployment default persona.')
  })

  it('keeps the character out of the prompt, because the card enters the conversation', async () => {
    const bench = await host()
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const agent = bench.agent(bench.session('s1'))
    bench.choose(agent, selection({ characterId: 'mira' }))
    await bench.step(agent)

    const text = await personaText(bench, agent)
    expect(text).not.toContain('Mira')
    expect(text).not.toContain('A harbour navigator.')
  })

  it('names the read-back tools, without which a compacted session cannot recover', async () => {
    const bench = await host()
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const agent = bench.agent(bench.session('s1'))
    bench.choose(agent, selection({ characterId: 'mira' }))
    await bench.step(agent)

    const text = await personaText(bench, agent)
    for (const tool of ['scene_set', 'scene_remove', 'scene_read', 'card_read']) {
      expect(text).toContain(tool)
    }
  })

  it('restores the whole pre-change stack when the ruleset is turned off', async () => {
    const bench = await host()
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const agent = bench.agent(bench.session('s1'))
    bench.choose(agent, selection({ characterId: 'mira', rulesetEnabled: false }))
    await bench.step(agent)

    expect(await personaText(bench, agent)).toBe('Deployment default persona.')
    expect(await sectionNames(bench, agent)).toContain('harness:identity')
  })

  it('uses the session ruleset text verbatim in place of the built-in one', async () => {
    const bench = await host()
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const agent = bench.agent(bench.session('s1'))
    bench.choose(agent, selection({ characterId: 'mira', rulesetOverride: 'Play it straight.' }))
    await bench.step(agent)

    expect(await personaText(bench, agent)).toBe(standing('Play it straight.'))
  })

  it('explains the composer marks only where a composition ships them', async () => {
    const off = await host()
    await off.ctx.plugin(RoleplayPrompt, promptConfig())
    const quiet = off.agent(off.session('s1'))
    off.choose(quiet, selection({ characterId: 'mira' }))
    await off.step(quiet)
    expect(await personaText(off, quiet)).not.toContain('[Dialogue]')

    const on = await host()
    await on.ctx.plugin(RoleplayPrompt, promptConfig({ inputMarks: true }))
    const agent = on.agent(on.session('s1'))
    on.choose(agent, selection({ characterId: 'mira' }))
    await on.step(agent)
    const text = await personaText(on, agent)
    // The three markers are the contract with the browser plugin that writes
    // them: a paragraph that names different ones teaches the model to read a
    // label no composer can produce.
    expect(text).toContain('[Dialogue]')
    expect(text).toContain('[Action]')
    expect(text).toContain('[Narration]')
  })

  it('installs the selection made before the agent was created, with no step', async () => {
    const bench = await host()
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    // A resumed session already carries its choice; the prompt must be in
    // place for the FIRST request, and creation is not awaited by the loop.
    const session = bench.session('s1')
    bench.ctx.roleplayConfig.set(session, selection({ characterId: 'mira' }))
    const agent = bench.agent(session)

    expect(await sectionNames(bench, agent)).toEqual(['deployment:persona'])
  })

  it('changes the ruleset mid-session on the next step, not on a new agent', async () => {
    const bench = await host([cardInput(), cardInput({ id: CharacterId('kai'), name: 'Kai' })])
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const agent = bench.agent(bench.session('s1'))
    bench.choose(agent, selection({ characterId: 'mira' }))
    await bench.step(agent)
    bench.choose(agent, selection({ characterId: 'kai', rulesetOverride: 'Play it straight.' }))
    await bench.step(agent)

    expect(await personaText(bench, agent)).toBe(standing('Play it straight.'))
  })

  it('keeps the ruleset when a session deselects its card', async () => {
    const bench = await host()
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const agent = bench.agent(bench.session('s1'))
    bench.choose(agent, selection({ characterId: 'mira' }))
    await bench.step(agent)
    bench.choose(agent, selection())
    await bench.step(agent)

    // The ruleset is not about which card plays: a session with none selected
    // is still a roleplay session and still gets the roleplay prompt.
    expect(await personaText(bench, agent)).toBe(standing(RoleplayPrompt.DEFAULT_ROLEPLAY_RULESET))
  })

  it('keeps the ruleset when the selected card left the library', async () => {
    const bench = await host()
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const agent = bench.agent(bench.session('s1'))
    bench.choose(agent, selection({ characterId: 'mira' }))
    await bench.step(agent)
    await bench.ctx.characterLibrary.deleteCharacter(CharacterId('mira'))
    await bench.step(agent)

    // The prompt never read the card, so deleting it changes nothing here.
    expect(await personaText(bench, agent)).toBe(standing(RoleplayPrompt.DEFAULT_ROLEPLAY_RULESET))
  })

  it('carries the scene roster in the standing text, so what is on record is never out of view', async () => {
    const bench = await host()
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira' }))
    record(session, 'mira', 'character', 'Mira', 'At the rail.')
    await bench.step(agent)

    // The ruleset alone tells the model to record what changed; it can only
    // recognize a change to a subject it knows is on record, and this is the
    // only channel that says so on every request.
    const text = await personaText(bench, agent)
    expect(text).toContain('On record in the scene, by id:')
    expect(text).toContain('[mira] Mira')
  })

  it('holds the standing text still for a description edit and moves it for a new subject', async () => {
    const bench = await host()
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira' }))
    record(session, 'mira', 'character', 'Mira', 'At the rail.')
    await bench.step(agent)
    const before = await personaText(bench, agent)

    // The affordability of standing on every request: a roleplay rewrites
    // descriptions turn by turn, and a standing text that moved with each one
    // would invalidate the prompt prefix every time the scene was kept current.
    record(session, 'mira', 'character', 'Mira', 'Back from the rail, hood up.')
    await bench.step(agent)
    expect(await personaText(bench, agent)).toBe(before)

    record(session, 'teo', 'character', 'Teo', 'Coiling rope.')
    await bench.step(agent)
    expect(await personaText(bench, agent)).toContain('[teo] Teo')
  })

  it('fails loud rather than picking a winner when dsh-persona writes the same section', async () => {
    const bench = await host()
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const agent = bench.agent(bench.session('s1'))
    bench.choose(agent, selection({ characterId: 'mira' }))
    await bench.step(agent)

    await expect(agent.ctx.plugin(Persona, { text: 'A second persona.' }).await())
      .rejects.toThrow(/"deployment:persona" is already registered/u)
  })

  it('injects an entry whose key was spoken inside the scan depth', async () => {
    const bench = await host()
    await bench.ctx.characterLibrary.putLorebook(lorebook('atlas', [loreEntry()]))
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira', lorebookIds: ['atlas'] }))
    bench.say(session, 'We reached the harbour before dark.')

    expect(await loreText(bench, agent)).toContain('The harbour freezes in winter.')
  })

  it('reaches the model with runtime context suppressed', async () => {
    const bench = await host()
    await bench.ctx.characterLibrary.putLorebook(lorebook('atlas', [loreEntry()]))
    // The shipped preset composes exactly this. While lore was a prompt
    // context, suppression returned `contexts: []` unconditionally and the
    // entries reached nothing at all; a conversation message is not on that
    // path.
    await bench.ctx.plugin(RoleplayPrompt, promptConfig({ includeRuntimeContext: false }))
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira', lorebookIds: ['atlas'] }))
    bench.say(session, 'We reached the harbour before dark.')

    expect(await loreText(bench, agent)).toContain('The harbour freezes in winter.')
  })

  it('publishes nothing new when the same keys match again', async () => {
    const bench = await host()
    await bench.ctx.characterLibrary.putLorebook(lorebook('atlas', [loreEntry()]))
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira', lorebookIds: ['atlas'] }))
    bench.say(session, 'We reached the harbour before dark.')
    const first = await bench.step(agent)
    const published = first.find(message => message.source.kind === 'roleplay-lore')
    expect(published).toBeDefined()
    // The published block is what a real loop would append; the tracker
    // follows the log, so the session has to carry it.
    session.append('user/message', published!, { surfaceOp: 'append' })

    bench.say(session, 'The harbour was quiet.')

    expect(await loreText(bench, agent)).toBeUndefined()
  })

  it('re-injects an entry after a compaction shadowed the block that carried it', async () => {
    const bench = await host()
    await bench.ctx.characterLibrary.putLorebook(lorebook('atlas', [loreEntry()]))
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira', lorebookIds: ['atlas'] }))
    bench.say(session, 'We reached the harbour before dark.')
    const published = (await bench.step(agent))
      .find(message => message.source.kind === 'roleplay-lore')
    session.append('user/message', published!, { surfaceOp: 'append' })
    const shadowed = session.events.at(-1)!.seq
    expect(await loreText(bench, agent)).toBeUndefined()

    // Compaction leaves the original event in the log and replaces its place
    // on the surface. A dedup that keyed on the log would refuse to inject
    // lore the model can no longer see, and there is no `scene_read` for lore.
    session.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'Earlier conversation, summarized.' }],
      source: { kind: 'user' },
    }), {
      surfaceOp: { op: 'replace', start: shadowed, end: shadowed },
      sourceEventSeqs: [shadowed],
    })

    expect(await loreText(bench, agent)).toContain('The harbour freezes in winter.')
  })

  it('covers both entries once a second key is spoken', async () => {
    const bench = await host()
    await bench.ctx.characterLibrary.putLorebook(lorebook('atlas', [
      loreEntry(),
      loreEntry({
        id: LorebookEntryId('e2'),
        keys: ['lighthouse'],
        content: 'The lighthouse has been dark for a year.',
        insertionOrder: 1,
      }),
    ]))
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira', lorebookIds: ['atlas'] }))
    bench.say(session, 'We reached the harbour past the lighthouse.')

    const text = await loreText(bench, agent)
    expect(text).toContain('The harbour freezes in winter.')
    expect(text).toContain('The lighthouse has been dark for a year.')
  })

  it('lists only the newly matched entry when a second key is spoken a turn later', async () => {
    const bench = await host()
    await bench.ctx.characterLibrary.putLorebook(lorebook('atlas', [
      loreEntry(),
      loreEntry({
        id: LorebookEntryId('e2'),
        keys: ['lighthouse'],
        content: 'The lighthouse has been dark for a year.',
        insertionOrder: 1,
      }),
    ]))
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira', lorebookIds: ['atlas'] }))
    bench.say(session, 'We reached the harbour before dark.')
    const published = (await bench.step(agent))
      .find(message => message.source.kind === 'roleplay-lore')
    session.append('user/message', published!, { surfaceOp: 'append' })

    bench.say(session, 'The lighthouse was dark.')

    // The harbour entry is still on the surface from the turn before. Listing
    // it again spends context restating what the model can already read, and
    // the block says it supersedes the earlier one, so a re-list reads as a
    // change to lore that did not change.
    const second = await loreText(bench, agent)
    expect(second).toContain('The lighthouse has been dark for a year.')
    expect(second).not.toContain('The harbour freezes in winter.')
  })

  it('lists an entry again, saying it supersedes, once the repeat window has passed', async () => {
    const bench = await host()
    await bench.ctx.characterLibrary.putLorebook(lorebook('atlas', [loreEntry()]))
    await bench.ctx.plugin(RoleplayPrompt, promptConfig({ loreRepeatTurns: 3 }))
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira', lorebookIds: ['atlas'] }))
    bench.say(session, 'We reached the harbour before dark.')
    const published = (await bench.step(agent))
      .find(message => message.source.kind === 'roleplay-lore')
    session.append('user/message', published!, { surfaceOp: 'append' })

    bench.say(session, 'The harbour was quiet.')
    expect(await loreText(bench, agent)).toBeUndefined()

    // The window is what bounds the suppression. Without an expiry a key
    // spoken again much later would stay silent for the rest of the session,
    // long after the block that answered it scrolled out of the model's reach.
    for (let turn = 1; turn <= 3; turn += 1) session.append('turn/start', { turn })

    const again = await loreText(bench, agent)
    expect(again).toContain('The harbour freezes in winter.')
    expect(again).toContain('This replaces the lore listed earlier')
  })

  it('says nothing about superseding when the block lists only unseen entries', async () => {
    const bench = await host()
    await bench.ctx.characterLibrary.putLorebook(lorebook('atlas', [
      loreEntry(),
      loreEntry({
        id: LorebookEntryId('e2'),
        keys: ['lighthouse'],
        content: 'The lighthouse has been dark for a year.',
        insertionOrder: 1,
      }),
    ]))
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira', lorebookIds: ['atlas'] }))
    bench.say(session, 'We reached the harbour before dark.')
    const published = (await bench.step(agent))
      .find(message => message.source.kind === 'roleplay-lore')
    session.append('user/message', published!, { surfaceOp: 'append' })

    bench.say(session, 'The lighthouse was dark.')

    // A block carrying only entries the model has never been told about
    // replaces nothing, and saying it does would describe a change to the
    // earlier block that did not happen.
    expect(await loreText(bench, agent)).not.toContain('This replaces the lore listed earlier')
  })

  it('drops the entry once its key has fallen out of the scan depth', async () => {
    const bench = await host()
    await bench.ctx.characterLibrary.putLorebook(lorebook('atlas', [loreEntry()]))
    await bench.ctx.plugin(RoleplayPrompt, promptConfig({ scanDepth: 2 }))
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira', lorebookIds: ['atlas'] }))
    bench.say(session, 'We reached the harbour before dark.')
    expect(await loreText(bench, agent)).toContain('The harbour freezes in winter.')

    bench.say(session, 'The crew slept.')
    bench.say(session, 'Morning came.')

    // The lore is not remembered from the turn that triggered it: the scan is
    // of the current window, so an entry leaves the request the same way it
    // entered it.
    expect(await loreText(bench, agent)).toBeUndefined()
  })

  it('never injects a disabled entry, however plainly its key was spoken', async () => {
    const bench = await host()
    await bench.ctx.characterLibrary
      .putLorebook(lorebook('atlas', [loreEntry({ enabled: false })]))
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira', lorebookIds: ['atlas'] }))
    bench.say(session, 'We reached the harbour before dark.')

    expect(await loreText(bench, agent)).toBeUndefined()
  })

  it('fails the step rather than dropping an entry over the count ceiling', async () => {
    const bench = await host()
    await bench.ctx.characterLibrary.putLorebook(lorebook('atlas', [
      loreEntry({ id: LorebookEntryId('a'), insertionOrder: 0 }),
      loreEntry({ id: LorebookEntryId('b'), insertionOrder: 1 }),
    ]))
    await bench.ctx.plugin(RoleplayPrompt, promptConfig({ maxInjectedEntries: 1 }))
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira', lorebookIds: ['atlas'] }))
    bench.say(session, 'We reached the harbour before dark.')

    await expect(loreText(bench, agent))
      .rejects.toThrow(/maxInjectedEntries is 1 but 2 entries matched/u)
  })

  it('fails the step rather than truncating over the character ceiling', async () => {
    const bench = await host()
    await bench.ctx.characterLibrary.putLorebook(lorebook('atlas', [loreEntry()]))
    await bench.ctx.plugin(RoleplayPrompt, promptConfig({ maxInjectedChars: 5 }))
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira', lorebookIds: ['atlas'] }))
    bench.say(session, 'We reached the harbour before dark.')

    await expect(loreText(bench, agent)).rejects.toThrow(/maxInjectedChars is 5/u)
  })

  it('publishes nothing at all while the session has selected no lorebook', async () => {
    const bench = await host()
    await bench.ctx.characterLibrary.putLorebook(lorebook('atlas', [loreEntry()]))
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira' }))
    bench.say(session, 'We reached the harbour before dark.')

    // The step's decision is what it would be with this row absent: the
    // listener is registered, matches nothing, and adds no message.
    expect(await bench.step(agent)).toEqual([])
  })

  it('starts injecting for a lorebook selected mid-conversation', async () => {
    const bench = await host()
    await bench.ctx.characterLibrary.putLorebook(lorebook('atlas', [loreEntry()]))
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira' }))
    bench.say(session, 'We reached the harbour before dark.')
    expect(await loreText(bench, agent)).toBeUndefined()

    bench.choose(agent, selection({ characterId: 'mira', lorebookIds: ['atlas'] }))

    expect(await loreText(bench, agent)).toContain('The harbour freezes in winter.')
  })

  it('injects nothing and warns when the selected lorebook left the library', async () => {
    const bench = await host()
    await bench.ctx.characterLibrary.putLorebook(lorebook('atlas', [loreEntry()]))
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const session = bench.session('s1')
    const agent = bench.agent(session)
    bench.choose(agent, selection({ characterId: 'mira', lorebookIds: ['atlas'] }))
    bench.say(session, 'We reached the harbour before dark.')
    await bench.ctx.characterLibrary.deleteLorebook(LorebookId('atlas'))

    expect(await loreText(bench, agent)).toBeUndefined()
  })

  it('restores the deployment prompt stack when its fiber is disposed (HMR safety)', async () => {
    const bench = await host()
    const fiber = await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    const agent = bench.agent(bench.session('s1'))
    bench.choose(agent, selection({ characterId: 'mira' }))
    await bench.step(agent)
    await fiber.dispose()

    expect(await personaText(bench, agent)).toBe('Deployment default persona.')
  })
})

describe('card_read after a memory-carrying block', () => {
  it('returns the memories with the card, so a compacted block recovers whole', async () => {
    const bench = await host()
    await bench.ctx.plugin(RoleplayPrompt, promptConfig())
    await bench.ctx.characterLibrary.putMemory({
      id: MemoryId('m1'),
      characterId: CharacterId('mira'),
      kind: 'summary',
      title: 'The night at the harbour',
      content: 'They waited out the storm together.',
    })
    const agent = bench.agent(bench.session('s1'))
    bench.choose(agent, selection({ characterId: 'mira' }))

    // The one reason memories ride INSIDE the character block: `card_read`
    // already recovers that block verbatim, so no second recovery tool and no
    // second source kind are needed for them.
    const result = await bench.ctx.tools.execute({
      signal: AbortSignal.timeout(5_000),
      callId: CallId('card-read-1'),
      name: 'card_read',
      arguments: {},
      agent,
    })
    const text = result.content
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join('')
    expect(text).toContain('Summary — The night at the harbour')
    expect(text).toContain('They waited out the storm together.')
  })
})
