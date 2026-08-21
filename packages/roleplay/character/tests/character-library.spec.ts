/**
 * The character library's durable contract: what survives a restart, what the
 * schema refuses to store, and who owns a record's timestamps. The tests run
 * over the real storage hub and JSON backend, because "readable after a
 * process restart" is the property the library exists for and a stubbed table
 * cannot demonstrate it.
 */

import { readFile, rm, writeFile } from 'node:fs/promises'
import { Context } from '@deepseek-ai/cordis'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import CharacterLibraryStore from '../src/index.ts'
import { CharacterId, LorebookId, MemoryId } from '../src/brand.ts'
import { cardInput, lorebook, memoryInput, sceneEntry, setupLibrary } from './helpers.ts'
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

describe('character memories', () => {
  it('opens a domain medium written before the memories table existed', async () => {
    const first = await library()
    const card = await first.ctx.characterLibrary.putCharacter(cardInput())
    const book = await first.ctx.characterLibrary.putLorebook(lorebook())
    // Strip the table the way a medium written by the pre-change spec holds
    // it: absent entirely, not present and empty.
    await first.dispose()
    harnesses.splice(harnesses.indexOf(first), 1)
    const file = join(first.root, 'roleplay.json')
    const snapshot = JSON.parse(await readFile(file, 'utf8')) as { tables: Record<string, unknown> }
    delete snapshot.tables.memories
    await writeFile(file, JSON.stringify(snapshot), 'utf8')

    const second = await library(first.root)
    expect(await second.ctx.characterLibrary.getCharacter(CharacterId('mira'))).toEqual(card)
    expect(await second.ctx.characterLibrary.getLorebook(LorebookId('harbour'))).toEqual(book)
    expect(await second.ctx.characterLibrary.listMemories(CharacterId('mira'))).toEqual([])
  })

  it('stamps createdAt on a new memory and preserves it through an edit', async () => {
    const harness = await library()
    const created = await harness.ctx.characterLibrary.putMemory(memoryInput())
    expect(created.createdAt).toBeGreaterThan(0)
    const edited = await harness.ctx.characterLibrary.putMemory(memoryInput({ title: 'Renamed' }))
    expect(edited.createdAt).toBe(created.createdAt)
    expect(edited.kind === 'summary' && edited.title).toBe('Renamed')
  })

  it('ignores a caller-supplied createdAt rather than trusting it', async () => {
    const harness = await library()
    const stored = await harness.ctx.characterLibrary.putMemory(
      { ...memoryInput(), createdAt: 1 } as never,
    )
    expect(stored.createdAt).toBeGreaterThan(1)
  })

  it('rejects a memory whose kind is not one of the four arms, naming kind', async () => {
    const harness = await library()
    await expect(harness.ctx.characterLibrary.putMemory(
      { ...memoryInput(), kind: 'rumour' } as never,
    )).rejects.toThrow(/invalid character memory[\s\S]*kind/u)
  })

  it('rejects a card-edit memory missing its after text', async () => {
    const harness = await library()
    await expect(harness.ctx.characterLibrary.putMemory({
      id: MemoryId('e1'),
      characterId: CharacterId('mira'),
      kind: 'card-edit',
      field: 'personality',
      before: 'Terse, dry.',
    } as never)).rejects.toThrow(/invalid character memory/u)
  })

  it('rejects a summary carrying a card-edit member', async () => {
    const harness = await library()
    await expect(harness.ctx.characterLibrary.putMemory(
      { ...memoryInput(), before: 'anything' } as never,
    )).rejects.toThrow(/invalid character memory/u)
  })

  it('rejects a card-edit naming a field outside the whitelist', async () => {
    const harness = await library()
    await expect(harness.ctx.characterLibrary.putMemory({
      id: MemoryId('e1'),
      characterId: CharacterId('mira'),
      kind: 'card-edit',
      field: 'first_mes',
      before: 'a',
      after: 'b',
    } as never)).rejects.toThrow(/invalid character memory/u)
  })

  it('answers the same list from listMemories and peekMemories', async () => {
    const harness = await library()
    await harness.ctx.characterLibrary.putMemory(memoryInput())
    await harness.ctx.characterLibrary.putMemory(memoryInput({ id: MemoryId('m2') }))
    expect(await harness.ctx.characterLibrary.listMemories(CharacterId('mira')))
      .toEqual(harness.ctx.characterLibrary.peekMemories(CharacterId('mira')))
  })

  it('lists only the memories the named character owns', async () => {
    const harness = await library()
    await harness.ctx.characterLibrary.putMemory(memoryInput())
    await harness.ctx.characterLibrary.putMemory(memoryInput({
      id: MemoryId('m2'),
      characterId: CharacterId('aldo'),
    }))
    expect((await harness.ctx.characterLibrary.listMemories(CharacterId('mira'))).map(m => m.id))
      .toEqual(['m1'])
  })

  it('orders equal stamps by id deterministically, not chronologically', async () => {
    const harness = await library()
    // Written newest-id-first so a stable sort on insertion order cannot pass
    // this by accident; both share one stamp, so `id` alone decides.
    const stamp = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    await harness.ctx.characterLibrary.putMemory(memoryInput({ id: MemoryId('m9') }))
    await harness.ctx.characterLibrary.putMemory(memoryInput({ id: MemoryId('m2') }))
    // A third, written between the two in id order, so the tiebreak has to
    // answer in BOTH directions rather than only the one insertion order
    // happens to ask for.
    await harness.ctx.characterLibrary.putMemory(memoryInput({ id: MemoryId('m5') }))
    stamp.mockRestore()
    const first = (await harness.ctx.characterLibrary.listMemories(CharacterId('mira'))).map(m => m.id)
    expect(first).toEqual(['m2', 'm5', 'm9'])

    await harness.dispose()
    harnesses.splice(harnesses.indexOf(harness), 1)
    const reopened = await library(harness.root)
    expect((await reopened.ctx.characterLibrary.listMemories(CharacterId('mira'))).map(m => m.id))
      .toEqual(first)
  })

  it('orders by createdAt ahead of id', async () => {
    const harness = await library()
    const stamp = vi.spyOn(Date, 'now').mockReturnValue(2)
    await harness.ctx.characterLibrary.putMemory(memoryInput({ id: MemoryId('m9') }))
    stamp.mockReturnValue(1)
    await harness.ctx.characterLibrary.putMemory(memoryInput({ id: MemoryId('m2') }))
    stamp.mockRestore()
    expect((await harness.ctx.characterLibrary.listMemories(CharacterId('mira'))).map(m => m.id))
      .toEqual(['m2', 'm9'])
  })

  it('reports whether a memory delete removed anything', async () => {
    const harness = await library()
    await harness.ctx.characterLibrary.putMemory(memoryInput())
    expect(await harness.ctx.characterLibrary.deleteMemory(MemoryId('m1'))).toBe(true)
    expect(await harness.ctx.characterLibrary.deleteMemory(MemoryId('m1'))).toBe(false)
  })

  it('deletes a character\'s memories with the card', async () => {
    const harness = await library()
    await harness.ctx.characterLibrary.putCharacter(cardInput())
    await harness.ctx.characterLibrary.putMemory(memoryInput())
    await harness.ctx.characterLibrary.putMemory(memoryInput({ id: MemoryId('m2') }))
    await harness.ctx.characterLibrary.putMemory(memoryInput({
      id: MemoryId('keep'),
      characterId: CharacterId('aldo'),
    }))
    expect(await harness.ctx.characterLibrary.deleteCharacter(CharacterId('mira'))).toBe(true)
    expect(await harness.ctx.characterLibrary.listMemories(CharacterId('mira'))).toEqual([])
    expect((await harness.ctx.characterLibrary.listMemories(CharacterId('aldo'))).map(m => m.id))
      .toEqual(['keep'])
  })

  it('removes the card before the memories, so a memory that escapes the sweep is unreachable', async () => {
    const harness = await library()
    await harness.ctx.characterLibrary.putCharacter(cardInput())
    await harness.ctx.characterLibrary.putMemory(memoryInput())
    // Enqueued after the cascade read its memory set: it survives, which the
    // contract permits. What it must never be is reachable.
    const cascade = harness.ctx.characterLibrary.deleteCharacter(CharacterId('mira'))
    const escapee = harness.ctx.characterLibrary.putMemory(memoryInput({ id: MemoryId('late') }))
    await Promise.all([cascade, escapee])
    expect(harness.ctx.characterLibrary.peekCharacter(CharacterId('mira'))).toBeNull()
  })

  it('finishes an interrupted sweep on a re-run', async () => {
    const harness = await library()
    await harness.ctx.characterLibrary.putCharacter(cardInput())
    await harness.ctx.characterLibrary.putMemory(memoryInput())
    await harness.ctx.characterLibrary.deleteCharacter(CharacterId('mira'))
    await harness.ctx.characterLibrary.putMemory(memoryInput({ id: MemoryId('stray') }))
    expect(await harness.ctx.characterLibrary.deleteCharacter(CharacterId('mira'))).toBe(false)
    expect(await harness.ctx.characterLibrary.listMemories(CharacterId('mira'))).toEqual([])
  })
})

describe('remote surface', () => {
  it('declares every library operation the browser editor needs', async () => {
    const harness = await library()
    expect(remoteMethods(harness.ctx.characterLibrary).map(marker => marker.method).sort())
      .toEqual([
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
  })
})

describe('use before the domain is open', () => {
  it('names the mistake for every record set, rather than answering with an empty one', () => {
    const ctx = new Context()
    // Constructed directly, so `[Service.init]` has not run and no table is
    // held yet. Answering "no records" here would read as an empty library
    // instead of a composition that used the store too early.
    const store = new CharacterLibraryStore(ctx)
    const opened = /used before its domain was opened/u

    expect(() => store.peekCharacter(CharacterId('mira'))).toThrow(opened)
    expect(() => store.peekLorebook(LorebookId('harbour'))).toThrow(opened)
    expect(() => store.peekMemories(CharacterId('mira'))).toThrow(opened)
  })
})
