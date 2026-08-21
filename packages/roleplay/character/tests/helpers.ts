import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import { SceneEntryId } from '@deepseek-ai/dsh-roleplay-scene'
import type { SceneEntry } from '@deepseek-ai/dsh-roleplay-scene'
import CharacterLibraryStore from '../src/index.ts'
import { CharacterId, LorebookEntryId, LorebookId, MemoryId } from '../src/brand.ts'
import type { CharacterCardInput, CharacterMemoryInput, Lorebook } from '../src/types.ts'

export interface LibraryHarness {
  readonly ctx: Context
  /** Storage root, so a second harness can reopen the same durable records. */
  readonly root: string
  dispose(): Promise<void>
}

/** Compose the library over the real storage hub, domain form, and JSON backend. */
export async function setupLibrary(existingRoot?: string): Promise<LibraryHarness> {
  const root = existingRoot ?? await mkdtemp(join(tmpdir(), 'dsh-roleplay-library-test-'))
  const ctx = new Context()
  try {
    await ctx.plugin(Storage)
    await ctx.plugin(StorageJson, { root })
    await ctx.plugin(StorageDomain, { backend: 'json' })
    await ctx.plugin(CharacterLibraryStore)
  } catch (error) {
    await ctx.fiber.dispose()
    if (existingRoot === undefined) await rm(root, { recursive: true, force: true })
    throw error
  }
  return {
    ctx,
    root,
    async dispose() {
      await ctx.fiber.dispose()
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

/** A scene entry for opening-scene fixtures. */
export function sceneEntry(id: string, type: string, name: string): SceneEntry {
  return { id: SceneEntryId(id), type, name, description: '' }
}

/** A minimally-populated lorebook. */
export function lorebook(overrides: Partial<Lorebook> = {}): Lorebook {
  return {
    id: LorebookId('harbour'),
    name: 'Harbour',
    description: '',
    entries: [{
      id: LorebookEntryId('tide'),
      keys: ['tide'],
      content: 'The tide turns at dusk.',
      enabled: true,
      insertionOrder: 0,
      extensions: {},
    }],
    extensions: {},
    ...overrides,
  }
}

/** A minimally-populated free-text memory; every test overrides what it is about. */
export function memoryInput(
  overrides: Partial<Extract<CharacterMemoryInput, { kind: 'summary' }>> = {},
): CharacterMemoryInput {
  return {
    id: MemoryId('m1'),
    characterId: CharacterId('mira'),
    kind: 'summary',
    title: 'The night at the harbour',
    content: 'They waited out the storm together.',
    ...overrides,
  }
}
