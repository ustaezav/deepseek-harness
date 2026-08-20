/**
 * The character library's durable contract: what survives a restart, what the
 * schema refuses to store, and who owns a record's timestamps. The tests run
 * over the real storage hub and JSON backend, because "readable after a
 * process restart" is the property the library exists for and a stubbed table
 * cannot demonstrate it.
 */

import { rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import { CharacterId, LorebookId } from '../src/brand.ts'
import { cardInput, lorebook, sceneEntry, setupLibrary } from './helpers.ts'
import type { LibraryHarness } from './helpers.ts'

const harnesses: LibraryHarness[] = []
const roots = new Set<string>()

async function library(existingRoot?: string): Promise<LibraryHarness> {
  const harness = await setupLibrary(existingRoot)
  harnesses.push(harness)
  roots.add(harness.root)
  return harness
}

afterEach(async () => {
  await Promise.all(harnesses.splice(0).map(harness => harness.dispose()))
  await Promise.all([...roots].map(root => rm(root, { recursive: true, force: true })))
  roots.clear()
})

describe('character library', () => {
  it('reads back a written card after the process that wrote it is gone', async () => {
    const first = await library()
    const written = await first.ctx.characterLibrary.putCharacter(cardInput())
    await first.dispose()
    harnesses.splice(harnesses.indexOf(first), 1)

    const second = await library(first.root)
    expect(await second.ctx.characterLibrary.getCharacter(CharacterId('mira'))).toEqual(written)
  })

  it('returns null for a card that was never written', async () => {
    const harness = await library()
    expect(await harness.ctx.characterLibrary.getCharacter(CharacterId('absent'))).toBeNull()
  })

  it('preserves unknown extensions fields byte-identically through a write/read cycle', async () => {
    const harness = await library()
    const extensions = {
      depth_prompt: { depth: 4, prompt: 'stay in character' },
      unknown_vendor_flag: true,
      nested: { list: [1, 'two', null] },
    }
    await harness.ctx.characterLibrary.putCharacter(cardInput({ extensions }))
    const stored = await harness.ctx.characterLibrary.getCharacter(CharacterId('mira'))
    expect(stored?.extensions).toEqual(extensions)
  })

  it('round-trips a card opening scene unchanged', async () => {
    const harness = await library()
    const initialScene = [
      sceneEntry('mira', 'character', 'Mira'),
      sceneEntry('harbour', 'location', 'Harbour'),
    ]
    await harness.ctx.characterLibrary.putCharacter(cardInput({ initialScene }))
    const stored = await harness.ctx.characterLibrary.getCharacter(CharacterId('mira'))
    expect(stored?.initialScene).toEqual(initialScene)
  })

  it('rejects a card whose opening scene repeats an entry id', async () => {
    const harness = await library()
    await expect(harness.ctx.characterLibrary.putCharacter(cardInput({
      initialScene: [sceneEntry('a', 'character', 'Mira'), sceneEntry('a', 'mood', 'Calm')],
    }))).rejects.toThrow(/duplicate opening-scene entry id/u)
  })

  it('rejects a card with no name', async () => {
    const harness = await library()
    await expect(harness.ctx.characterLibrary.putCharacter(cardInput({ name: '' })))
      .rejects.toThrow(/invalid character card/u)
  })

  it('owns both timestamps: createdAt survives an edit, updatedAt moves', async () => {
    const harness = await library()
    const created = await harness.ctx.characterLibrary.putCharacter(cardInput())
    const edited = await harness.ctx.characterLibrary.putCharacter(cardInput({ name: 'Mira Vell' }))
    expect(edited.createdAt).toBe(created.createdAt)
    expect(edited.updatedAt).toBeGreaterThanOrEqual(created.updatedAt)
    expect(edited.name).toBe('Mira Vell')
  })

  it('ignores caller-supplied timestamps rather than trusting them', async () => {
    const harness = await library()
    const input = { ...cardInput(), createdAt: 1, updatedAt: 2 }
    const stored = await harness.ctx.characterLibrary.putCharacter(input)
    expect(stored.createdAt).toBeGreaterThan(2)
  })

  it('lists cards by name then id, whatever order they were written in', async () => {
    const harness = await library()
    await harness.ctx.characterLibrary.putCharacter(cardInput({ id: CharacterId('z'), name: 'Aldo' }))
    await harness.ctx.characterLibrary.putCharacter(cardInput({ id: CharacterId('a'), name: 'Mira' }))
    await harness.ctx.characterLibrary.putCharacter(cardInput({ id: CharacterId('b'), name: 'Aldo' }))
    expect((await harness.ctx.characterLibrary.listCharacters()).map(card => card.id))
      .toEqual(['b', 'z', 'a'])
  })

  it('reports whether a delete removed anything', async () => {
    const harness = await library()
    await harness.ctx.characterLibrary.putCharacter(cardInput())
    expect(await harness.ctx.characterLibrary.deleteCharacter(CharacterId('mira'))).toBe(true)
    expect(await harness.ctx.characterLibrary.deleteCharacter(CharacterId('mira'))).toBe(false)
    expect(await harness.ctx.characterLibrary.listCharacters()).toEqual([])
  })
})

describe('lorebook library', () => {
  it('reads back a written lorebook with its entries', async () => {
    const harness = await library()
    const written = await harness.ctx.characterLibrary.putLorebook(lorebook())
    expect(await harness.ctx.characterLibrary.getLorebook(LorebookId('harbour'))).toEqual(written)
  })

  it('rejects a lorebook that repeats an entry id', async () => {
    const harness = await library()
    const duplicate = lorebook()
    await expect(harness.ctx.characterLibrary.putLorebook({
      ...duplicate,
      entries: [...duplicate.entries, ...duplicate.entries],
    })).rejects.toThrow(/duplicate lorebook entry id/u)
  })

  it('rejects a lorebook with no name', async () => {
    const harness = await library()
    await expect(harness.ctx.characterLibrary.putLorebook(lorebook({ name: '' })))
      .rejects.toThrow(/invalid lorebook/u)
  })

  it('lists lorebooks by name then id', async () => {
    const harness = await library()
    await harness.ctx.characterLibrary.putLorebook(lorebook({ id: LorebookId('z'), name: 'Ports' }))
    await harness.ctx.characterLibrary.putLorebook(lorebook({ id: LorebookId('a'), name: 'Ports' }))
    expect((await harness.ctx.characterLibrary.listLorebooks()).map(book => book.id))
      .toEqual(['a', 'z'])
  })

  it('returns null for an unwritten lorebook and reports an absent delete', async () => {
    const harness = await library()
    expect(await harness.ctx.characterLibrary.getLorebook(LorebookId('absent'))).toBeNull()
    expect(await harness.ctx.characterLibrary.deleteLorebook(LorebookId('absent'))).toBe(false)
  })
})

describe('remote surface', () => {
  it('declares every library operation the browser editor needs', async () => {
    const harness = await library()
    expect(remoteMethods(harness.ctx.characterLibrary).map(marker => marker.method).sort())
      .toEqual([
        'deleteCharacter',
        'deleteLorebook',
        'getCharacter',
        'getLorebook',
        'listCharacters',
        'listLorebooks',
        'putCharacter',
        'putLorebook',
      ])
  })
})
