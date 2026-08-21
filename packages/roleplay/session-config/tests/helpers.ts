import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { createScope } from '@deepseek-ai/dsh-scope'
import AgentRegistry, { agentEvents, Inbox } from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import CharacterLibraryStore, { CharacterId, LorebookId } from '@deepseek-ai/dsh-roleplay-character'
import type { CharacterCardInput, Lorebook } from '@deepseek-ai/dsh-roleplay-character'
import RoleplaySessionConfigService from '../src/index.ts'
import type { Config } from '../src/index.ts'

/** A composed host with the library, the session store, and the selection service. */
export interface ConfigHarness {
  readonly ctx: Context
  /** Create a live session owned by this harness. */
  session(id: string): Session
  /**
   * Publish an agent over a live session, exactly as the registry's own
   * lifecycle does: entered, then announced.
   */
  agent(session: Session): Agent
  dispose(): Promise<void>
}

/**
 * Compose the selection service over real storage, a real session store, and a
 * real agent registry.
 * @param config - row overrides; the ceilings default high enough that a test
 * not about them never trips one.
 */
export async function setupConfig(config: Partial<Config> = {}): Promise<ConfigHarness> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-roleplay-config-test-'))
  const ctx = new Context()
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
    ...config,
  })
  const detachers: (() => void)[] = []
  return {
    ctx,
    session: id => ctx.sessions.create(SessionId(id)),
    agent(session) {
      const agent = stubAgent(ctx, session)
      detachers.push(ctx.agents.enter(agent, undefined))
      ctx.agents.announce(agent)
      return agent
    },
    async dispose() {
      for (const detach of detachers.reverse()) detach()
      await ctx.fiber.dispose()
      await rm(root, { recursive: true, force: true })
    },
  }
}

/**
 * The smallest agent the registry accepts over a live session. Only the
 * fields the selection consumers touch carry real behaviour; the loop's own
 * driving surface is not what these tests are about.
 * @param ctx - the host context the agent's own scope descends from.
 * @param session - the live session this agent owns.
 * @returns the unpublished agent.
 */
function stubAgent(ctx: Context, session: Session): Agent {
  return {
    id: session.id,
    options: {},
    session,
    inbox: new Inbox(session, { inserted: () => {}, discarded: () => {}, claimed: () => {} }),
    status: 'idle',
    ctx: createScope(ctx, { agent: session.id }).ctx,
    send: () => {},
    followup: () => {},
    steer: () => ({ outcome: Promise.resolve({ status: 'rejected' as const }) }),
    inject: () => {},
    cancel: () => {},
    runMaintenance: task => task(new AbortController().signal),
    whenIdle: () => Promise.resolve(),
  }
}

/**
 * Drive one `agent/pre-step` round through the same scoped dispatcher the
 * loop uses, so an agent-scoped listener is reached exactly as in production.
 * @param ctx - the host context to dispatch through.
 * @param agent - the agent proposing the step.
 */
export async function preStep(ctx: Context, agent: Agent): Promise<void> {
  await agentEvents(ctx, agent).waterfall(
    'agent/pre-step',
    { messages: [], turn: 1, step: 1, signal: new AbortController().signal },
    () => Promise.resolve({ kind: 'enter' as const, messages: [] }),
  )
}

/** A minimally-populated card; every test overrides only what it is about. */
export function cardInput(overrides: Partial<CharacterCardInput> = {}): CharacterCardInput {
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

/** A minimally-populated lorebook. */
export function lorebook(id = 'harbour'): Lorebook {
  return {
    id: LorebookId(id),
    name: id,
    description: '',
    entries: [],
    extensions: {},
  }
}
