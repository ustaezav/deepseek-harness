/**
 * The library as a deployment actually composes it: a `cordis.yml` booted
 * through the real Loader, a card written, the whole composition torn down,
 * and the card read back from a second cold boot over the same storage root.
 * A hand-built `ctx.plugin(...)` chain cannot show that the row loads from a
 * config file at all.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Include from '@deepseek-ai/cordis-plugin-include'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import CharacterLibraryStore from '../src/index.ts'
import { CharacterId } from '../src/brand.ts'
import { cardInput, sceneEntry } from './helpers.ts'

let root: string | undefined
const contexts: Context[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

async function loadComposition(configPath: string): Promise<Context> {
  const ctx = new Context()
  contexts.push(ctx)
  ctx.baseUrl = pathToFileURL(root as string).href + '/'
  await ctx.plugin(Loader)
  ctx.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-storage', Storage],
    ['@deepseek-ai/dsh-storage-json', StorageJson],
    ['@deepseek-ai/dsh-storage-domain', StorageDomain],
    ['@deepseek-ai/dsh-roleplay-character', CharacterLibraryStore],
  ])
  ctx.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as unknown as NonNullable<typeof ctx.loader.internal>
  await ctx.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(configPath).href },
  })
  await ctx.loader.await()
  const unloaded = [...ctx.loader.entries()]
    .filter(entry => entry.fiber === undefined && !entry.disabled)
    .map(entry => entry.options.name)
  expect(unloaded).toEqual([])
  return ctx
}

describe('the character library through a real Loader composition', () => {
  it('serves a card written before a cold restart, opening scene and extensions intact', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-roleplay-library-loader-'))
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, [
      "- name: '@deepseek-ai/dsh-storage'",
      "- name: '@deepseek-ai/dsh-storage-json'",
      '  config:',
      `    root: ${JSON.stringify(join(root, 'storage'))}`,
      "- name: '@deepseek-ai/dsh-storage-domain'",
      '  config:',
      '    backend: json',
      "- name: '@deepseek-ai/dsh-roleplay-character'",
      '',
    ].join('\n'))

    const first = await loadComposition(configPath)
    expect(first.characterLibrary.typertRemote.namespace).toBe('characterLibrary')
    expect(remoteMethods(first.characterLibrary).map(marker => marker.method).sort()).toEqual([
      'deleteCharacter',
      'deleteLorebook',
      'deleteMemory',
      'getCharacter',
      'getLorebook',
      'listCharacters',
      'listLorebooks',
      'listMemories',
      'putCharacter',
      'putLorebook',
      'putMemory',
    ])

    const written = await first.characterLibrary.putCharacter(cardInput({
      initialScene: [sceneEntry('harbour', 'location', 'Harbour')],
      extensions: { vendor_flag: 'kept' },
    }))

    await first.fiber.dispose()
    contexts.splice(contexts.indexOf(first), 1)

    const second = await loadComposition(configPath)
    expect(await second.characterLibrary.getCharacter(CharacterId('mira'))).toEqual(written)
  })
})
