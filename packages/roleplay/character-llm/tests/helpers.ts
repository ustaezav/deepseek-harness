import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime, { LlmAdapter } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import CharacterLibraryStore, { CharacterId } from '@deepseek-ai/dsh-roleplay-character'
import type { CharacterCardInput } from '@deepseek-ai/dsh-roleplay-character'
import RoleplaySessionConfigService from '@deepseek-ai/dsh-roleplay-session-config'
import CharacterMemoryExtractService from '../src/index.ts'
import type { Config } from '../src/index.ts'
import CharacterOpeningComposeService from '../src/opening.ts'
import type { Config as OpeningConfig } from '../src/opening.ts'

export const PROVIDER = 'stub-provider'
export const MODEL = 'stub-model'

/**
 * One recorded dispatch through the stubbed seam, so a test can assert the
 * logged request equals what was actually sent.
 */
interface Dispatch {
  readonly options: GenerateOptions
}

/** The stub the extraction dispatches through; every test decides its reply. */
class StubAdapter extends LlmAdapter {
  /** Every dispatch this adapter received, in order. */
  readonly dispatches: Dispatch[] = []
  /** The text the next dispatch answers with. */
  reply = '{}'
  /** Replaces the ordinary stop finish when set. */
  finish: StreamChunk | undefined

  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.dispatches.push({ options })
    await Promise.resolve()
    if (this.finish !== undefined) {
      yield this.finish
      return
    }
    yield { type: 'text-delta', index: 0, text: this.reply }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

/** A composed host with the library, the selection service, and the extraction service. */
export interface ExtractHarness {
  readonly ctx: Context
  /** The stubbed seam: what it received, and what the next dispatch answers with. */
  readonly adapter: {
    readonly dispatches: readonly Dispatch[]
    reply: string
    finish: StreamChunk | undefined
  }
  session(id: string): Session
  dispose(): Promise<void>
}

/** The row config these tests do not vary; every mount must still state it. */
/**
 * Extraction config overrides. `maxOutputTokens` is spelled out so a spec can
 * pass it explicitly as `undefined` to mean "this row sets no cap", which
 * `exactOptionalPropertyTypes` otherwise forbids and a destructuring default
 * would silently turn back into the default. {@link ComposeOverrides} spells
 * out its route pair for the same reason.
 */
export type ExtractOverrides =
  Omit<Partial<Config>, 'maxOutputTokens'> & { maxOutputTokens?: number | undefined }

function extractConfig(overrides: ExtractOverrides = {}): Config {
  const { maxOutputTokens, ...rest } = overrides
  const cap = 'maxOutputTokens' in overrides ? maxOutputTokens : 2048
  return {
    timeoutMs: 30_000,
    maxInputBytes: 400_000,
    maxProposedEntries: 8,
    ...rest,
    ...cap === undefined ? {} : { maxOutputTokens: cap },
  }
}

/**
 * Compose the extraction service over real storage, a real session store, and a
 * stubbed LLM seam.
 * @param config - row overrides for the test at hand.
 * @param route - whether the row pins an explicit auxiliary route.
 * @returns the composed harness.
 */
export async function setupExtract(
  config: ExtractOverrides = {},
  route: 'configured' | 'unset' = 'configured',
  defaultModel?: { provider: string; model: string },
): Promise<ExtractHarness> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-roleplay-extract-test-'))
  const ctx = new Context()
  const adapter = new StubAdapter()
  void new LlmRuntime(ctx)
  ctx.llm.registerAdapter([PROVIDER], adapter)
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  await ctx.plugin(SessionStore)
  await ctx.plugin(CharacterLibraryStore)
  await ctx.plugin(RoleplaySessionConfigService, {
    userName: 'Ren',
    maxInjectedMemories: 32,
    maxInjectedChars: 8000,
  })
  // Stands in for the base layer's agent-default-model service, which the
  // route's last arm reads through ctx.get rather than injecting.
  if (defaultModel !== undefined) {
    ctx.provide('agentDefaultModel', { currentSelection: () => defaultModel } as never)
  }
  await ctx.plugin(CharacterMemoryExtractService, extractConfig({
    ...route === 'configured' ? { provider: PROVIDER, model: MODEL } : {},
    ...config,
  }))
  return {
    ctx,
    adapter,
    session: id => ctx.sessions.create(SessionId(id)),
    async dispose() {
      await ctx.fiber.dispose()
      await rm(root, { recursive: true, force: true })
    },
  }
}

/** A minimally-populated card; every test overrides only what it is about. */
export function cardInput(overrides: Partial<CharacterCardInput> = {}): CharacterCardInput {
  return {
    id: CharacterId('mira'),
    name: 'Mira',
    description: 'A harbour navigator.',
    personality: 'Terse, dry.',
    scenario: 'A storm is coming in.',
    first_mes: 'You are late.',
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

/** A composed host with the library, the selection service, and the compose service. */
export interface ComposeHarness extends ExtractHarness {
  readonly ctx: Context
}

/**
 * Compose row overrides. The route pair and the cap are spelled out so a spec
 * can pass each explicitly as `undefined` to mean "this row pins no route" and
 * "this row sets no cap", which `exactOptionalPropertyTypes` otherwise forbids.
 */
export type ComposeOverrides = Omit<Partial<OpeningConfig>, 'provider' | 'model' | 'maxOutputTokens'>
  & { provider?: string | undefined; model?: string | undefined; maxOutputTokens?: number | undefined }

/** The compose row config these tests do not vary; every mount must still state it. */
function composeConfig(overrides: ComposeOverrides = {}): OpeningConfig {
  const { provider, model, maxOutputTokens, ...rest } = overrides
  const pinned = 'provider' in overrides || 'model' in overrides
    ? { ...provider === undefined ? {} : { provider }, ...model === undefined ? {} : { model } }
    : { provider: PROVIDER, model: MODEL }
  const cap = 'maxOutputTokens' in overrides ? maxOutputTokens : 2048
  return {
    ...pinned,
    ...cap === undefined ? {} : { maxOutputTokens: cap },
    timeoutMs: 30_000,
    maxSceneEntries: 8,
    maxInstructionChars: 500,
    ...rest,
  }
}

/**
 * Compose the opening-compose service over real storage, a real session store,
 * and a stubbed LLM seam.
 * @param config - row overrides for the test at hand.
 * @returns the composed harness.
 */
export async function setupCompose(
  config: ComposeOverrides = {},
  defaultModel?: { provider: string; model: string },
): Promise<ComposeHarness> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-roleplay-opening-test-'))
  const ctx = new Context()
  const adapter = new StubAdapter()
  void new LlmRuntime(ctx)
  ctx.llm.registerAdapter([PROVIDER], adapter)
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  await ctx.plugin(SessionStore)
  await ctx.plugin(CharacterLibraryStore)
  await ctx.plugin(RoleplaySessionConfigService, {
    userName: 'Ren',
    maxInjectedMemories: 32,
    maxInjectedChars: 8000,
  })
  // Stands in for the base layer's agent-default-model service, which the
  // route's last arm reads through ctx.get rather than injecting.
  if (defaultModel !== undefined) {
    ctx.provide('agentDefaultModel', { currentSelection: () => defaultModel } as never)
  }
  await ctx.plugin(CharacterOpeningComposeService, composeConfig(config))
  return {
    ctx,
    adapter,
    session: id => ctx.sessions.create(SessionId(id)),
    async dispose() {
      await ctx.fiber.dispose()
      await rm(root, { recursive: true, force: true })
    },
  }
}
