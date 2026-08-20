/**
 * The import and export verbs over a real character library on real storage,
 * because the properties under test — which identity an import lands under,
 * and that a second import of the same file does not overwrite an unrelated
 * card — are about the library and not about the codec.
 */

import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Storage from '@deepseek-ai/dsh-storage'
import * as StorageDomain from '@deepseek-ai/dsh-storage-domain'
import * as StorageJson from '@deepseek-ai/dsh-storage-json'
import CharacterLibraryStore, { CharacterId, LorebookId } from '@deepseek-ai/dsh-roleplay-character'
import CharacterInterchangeService, { DSH_EXTENSION_KEY, freeId, slugify } from '../src/index.ts'

const contexts: Context[] = []
const roots: string[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

const fixture = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))).toString('base64')

async function host(): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-roleplay-interchange-test-'))
  roots.push(root)
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(Storage)
  await ctx.plugin(StorageJson, { root })
  await ctx.plugin(StorageDomain, { backend: 'json' })
  await ctx.plugin(CharacterLibraryStore)
  await ctx.plugin(CharacterInterchangeService)
  return ctx
}

describe('slugify and freeId', () => {
  it('collapses a display name into a library identity', () => {
    expect(slugify('Mira Calloway')).toBe('mira-calloway')
    expect(slugify('  ~!@  ')).toBe('imported')
  })

  it('walks past an identity already in use rather than overwriting it', () => {
    const taken = new Set(['mira', 'mira-2'])
    expect(freeId('mira', id => taken.has(id))).toBe('mira-3')
  })
})

describe('importCard', () => {
  it('stores a V2 JSON card under an identity derived from its name', async () => {
    const ctx = await host()
    const card = await ctx.characterCodec.importCard(fixture('card-v2.json'), 'json')
    expect(String(card.id)).toBe('mira-calloway')
    expect(ctx.characterLibrary.peekCharacter(CharacterId('mira-calloway'))?.name).toBe('Mira Calloway')
  })

  it('stores a PNG card with its image as the avatar', async () => {
    const ctx = await host()
    const card = await ctx.characterCodec.importCard(fixture('card-v2.png'), 'png')
    expect(card.avatar?.startsWith('data:image/png;base64,')).toBe(true)
  })

  it('adds a second record rather than overwriting a foreign card of the same name', async () => {
    const ctx = await host()
    await ctx.characterCodec.importCard(fixture('card-v2.json'), 'json')
    const second = await ctx.characterCodec.importCard(fixture('card-v2.json'), 'json')
    expect(String(second.id)).toBe('mira-calloway-2')
    expect(await ctx.characterLibrary.listCharacters()).toHaveLength(2)
  })

  it('updates in place when a card this library exported comes home', async () => {
    const ctx = await host()
    const first = await ctx.characterCodec.importCard(fixture('card-v2.json'), 'json')
    const exported = ctx.characterCodec.exportCard(first.id, 'json')
    const back = await ctx.characterCodec.importCard(exported.base64, 'json')
    expect(String(back.id)).toBe(String(first.id))
    expect(await ctx.characterLibrary.listCharacters()).toHaveLength(1)
  })

  it('imports nothing when the payload is not JSON', async () => {
    const ctx = await host()
    await expect(ctx.characterCodec.importCard(Buffer.from('not json').toString('base64'), 'json'))
      .rejects.toThrow(/malformed character card: not valid JSON/)
    expect(await ctx.characterLibrary.listCharacters()).toHaveLength(0)
  })

  it('imports nothing when the PNG payload is empty', async () => {
    const ctx = await host()
    await expect(ctx.characterCodec.importCard('', 'png'))
      .rejects.toThrow(/payload is empty/)
    expect(await ctx.characterLibrary.listCharacters()).toHaveLength(0)
  })
})

describe('exportCard', () => {
  it('names the file after the card and carries JSON bytes', async () => {
    const ctx = await host()
    const card = await ctx.characterCodec.importCard(fixture('card-v2.json'), 'json')
    const file = ctx.characterCodec.exportCard(card.id, 'json')
    expect(file.filename).toBe('mira-calloway.json')
    expect(file.mediaType).toBe('application/json')
    expect(JSON.parse(Buffer.from(file.base64, 'base64').toString('utf8'))).toMatchObject({
      spec: 'chara_card_v2',
    })
  })

  it('writes a PNG for a card that has one', async () => {
    const ctx = await host()
    const card = await ctx.characterCodec.importCard(fixture('card-v2.png'), 'png')
    const file = ctx.characterCodec.exportCard(card.id, 'png')
    expect(file.filename).toBe('mira-calloway.png')
    expect(file.mediaType).toBe('image/png')
  })

  it('refuses a card the library does not hold', async () => {
    const ctx = await host()
    expect(() => ctx.characterCodec.exportCard(CharacterId('absent'), 'json'))
      .toThrow(/no character card 'absent' in the library/)
  })
})

describe('lorebook interchange', () => {
  it('imports a world-info file under a name the caller supplies', async () => {
    const ctx = await host()
    const book = await ctx.characterCodec.importLorebook(fixture('world-info.json'), 'Kelmarrow docks')
    expect(String(book.id)).toBe('kelmarrow-docks')
    expect(book.entries).toHaveLength(3)
  })

  it('round-trips through storage with entry order preserved', async () => {
    const ctx = await host()
    const book = await ctx.characterCodec.importLorebook(fixture('world-info.json'), 'Kelmarrow')
    const file = ctx.characterCodec.exportLorebook(book.id)
    const again = await ctx.characterCodec.importLorebook(file.base64, 'Kelmarrow again')
    expect(again.entries.map(entry => entry.content)).toEqual(book.entries.map(entry => entry.content))
  })

  it('refuses a lorebook the library does not hold', async () => {
    const ctx = await host()
    expect(() => ctx.characterCodec.exportLorebook(LorebookId('absent')))
      .toThrow(/no lorebook 'absent' in the library/)
  })
})

describe("a card's embedded lorebook", () => {
  const bookOf = (ctx: Context, id: string) => ctx.characterLibrary.peekLorebook(LorebookId(id))

  it('becomes a library lorebook the session can select', async () => {
    const ctx = await host()
    const card = await ctx.characterCodec.importCard(fixture('card-v3.json'), 'json')
    const book = bookOf(ctx, 'teo-vance')
    expect(book?.name).toBe('Kelmarrow docks')
    expect(book?.entries.map(entry => entry.content))
      .toEqual(['Kelmarrow harbour silts up every spring.'])
    expect(card.extensions[DSH_EXTENSION_KEY]).toMatchObject({ lorebookId: 'teo-vance' })
  })

  it('creates no lorebook for a card that carries none', async () => {
    const ctx = await host()
    await ctx.characterCodec.importCard(fixture('card-v2.json'), 'json')
    expect(await ctx.characterLibrary.listLorebooks()).toHaveLength(0)
  })

  it('exports the library copy, so an edit to the book leaves with the card', async () => {
    const ctx = await host()
    const card = await ctx.characterCodec.importCard(fixture('card-v3.json'), 'json')
    const book = bookOf(ctx, 'teo-vance')!
    await ctx.characterLibrary.putLorebook({
      ...book,
      entries: [{ ...book.entries[0]!, content: 'The harbour was dredged last autumn.' }],
    })
    const file = ctx.characterCodec.exportCard(card.id, 'json')
    const document = JSON.parse(Buffer.from(file.base64, 'base64').toString('utf8')) as {
      data: { character_book: { entries: { content: string }[] } }
    }
    expect(document.data.character_book.entries[0]?.content)
      .toBe('The harbour was dredged last autumn.')
  })

  it('updates the same lorebook when the card comes home, rather than adding a second', async () => {
    const ctx = await host()
    const card = await ctx.characterCodec.importCard(fixture('card-v3.json'), 'json')
    const exported = ctx.characterCodec.exportCard(card.id, 'json')
    await ctx.characterCodec.importCard(exported.base64, 'json')
    expect(await ctx.characterLibrary.listLorebooks()).toHaveLength(1)
    expect(await ctx.characterLibrary.listCharacters()).toHaveLength(1)
  })

  it('walks past a lorebook identity already in use', async () => {
    const ctx = await host()
    await ctx.characterCodec.importLorebook(fixture('world-info.json'), 'Teo Vance')
    await ctx.characterCodec.importCard(fixture('card-v3.json'), 'json')
    expect(bookOf(ctx, 'teo-vance-2')?.name).toBe('Kelmarrow docks')
  })

  it('falls back to the copy the card arrived with once the lorebook is deleted', async () => {
    const ctx = await host()
    const card = await ctx.characterCodec.importCard(fixture('card-v3.json'), 'json')
    expect(await ctx.characterLibrary.deleteLorebook(LorebookId('teo-vance'))).toBe(true)
    const file = ctx.characterCodec.exportCard(card.id, 'json')
    const document = JSON.parse(Buffer.from(file.base64, 'base64').toString('utf8')) as {
      data: { character_book: { entries: { content: string }[] } }
    }
    expect(document.data.character_book.entries[0]?.content)
      .toBe('Kelmarrow harbour silts up every spring.')
  })
})
