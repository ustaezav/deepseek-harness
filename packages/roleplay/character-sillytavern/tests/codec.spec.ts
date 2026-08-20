/**
 * The codec's one real claim: a document goes in, a record comes out, and the
 * document that comes back carries everything the first one did. Field-by-field
 * assertions pass while silently dropping unknown data, so every case here
 * ends in a round-trip comparison against the document itself.
 *
 * The fixtures are hand-built to the published V2 and V3 specifications rather
 * than taken from a real export, so they exercise the documented shapes and
 * not whatever one particular tool happens to emit.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { DSH_EXTENSION_KEY, embeddedBook, linkedLorebookId, parseCard, parseCardPng, parseCharacterBook, parseLorebook, serializeCard, serializeCardPng, serializeCharacterBook, serializeLorebook } from '../src/index.ts'
import { SceneEntryId } from '@deepseek-ai/dsh-roleplay-scene'

const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))))

const json = (name: string): unknown => JSON.parse(Buffer.from(fixture(name)).toString('utf8'))

const mint = (name: string): string => `minted:${name}`

describe('character card JSON', () => {
  it('maps the V2 fields a library models', () => {
    const card = parseCard(json('card-v2.json'), mint)
    expect(card.name).toBe('Mira Calloway')
    expect(card.creator).toBe('harbourworks')
    expect(card.character_version).toBe('1.3')
    expect(card.tags).toEqual(['original', 'mystery', 'slow-burn'])
    expect(card.alternate_greetings).toHaveLength(2)
    expect(card.system_prompt).toBe('Stay in character. Never narrate for {{user}}.')
    expect(card.post_history_instructions).toBe('Keep replies under four sentences.')
  })

  it('mints an identity only for a card that carries none', () => {
    expect(String(parseCard(json('card-v2.json'), mint).id)).toBe('minted:Mira Calloway')
  })

  it('round-trips a V2 document without losing a field', () => {
    const document = json('card-v2.json')
    const back = serializeCard(parseCard(document, mint))
    expect(back).toEqual(withOurKey(document, 'minted:Mira Calloway'))
  })

  it('round-trips a V3 document, character_book and all', () => {
    const document = json('card-v3.json')
    const card = parseCard(document, mint)
    const back = serializeCard(card)
    expect(back.spec).toBe('chara_card_v3')
    expect(back.spec_version).toBe('3.0')
    expect(back).toEqual(withOurKey(document, 'minted:Teo Vance'))
    expect(back.data['character_book']).toEqual((document as CardShape).data['character_book'])
  })

  it('keeps an unknown field this harness has never heard of', () => {
    const document = withData(json('card-v2.json'), { invented_by_a_future_tool: { nested: [1, 2, 3] } })
    const back = serializeCard(parseCard(document, mint))
    expect(back.data['invented_by_a_future_tool']).toEqual({ nested: [1, 2, 3] })
  })

  it('returns the same identity when a card this library exported comes home', () => {
    const first = parseCard(json('card-v2.json'), () => 'mira')
    const second = parseCard(serializeCard(first), () => 'a-different-id')
    expect(String(second.id)).toBe('mira')
  })

  it('carries an opening scene out and back', () => {
    const authored = {
      ...parseCard(json('card-v2.json'), mint),
      initialScene: [{ id: SceneEntryId('mira'), type: 'character', name: 'Mira', description: 'At the rail.' }],
    }
    const back = parseCard(serializeCard(authored), mint)
    expect(back.initialScene).toEqual(authored.initialScene)
  })

  it('gives a foreign card an empty opening scene', () => {
    expect(parseCard(json('card-v2.json'), mint).initialScene).toEqual([])
  })

  it('rejects an unknown spec, naming what it got', () => {
    expect(() => parseCard({ spec: 'chara_card_v9', spec_version: '9.0', data: { name: 'x' } }, mint))
      .toThrow(/`spec` must be one of chara_card_v2, chara_card_v3 \(got "chara_card_v9"\)/)
  })

  it('rejects a document with no data object', () => {
    expect(() => parseCard({ spec: 'chara_card_v2', spec_version: '2.0' }, mint))
      .toThrow(/`data` must be an object/)
  })

  it('rejects a card with no name, because a library listing needs one', () => {
    expect(() => parseCard({ spec: 'chara_card_v2', spec_version: '2.0', data: {} }, mint))
      .toThrow(/`data.name` must be a non-empty string/)
  })
})

describe('character card PNG', () => {
  it('reads the card out of the chara chunk and keeps the image as the avatar', () => {
    const card = parseCardPng(fixture('card-v2.png'), mint)
    expect(card.name).toBe('Mira Calloway')
    expect(card.avatar?.startsWith('data:image/png;base64,')).toBe(true)
  })

  it('writes a PNG another reader finds the card in', () => {
    const card = parseCardPng(fixture('card-v2.png'), mint)
    const written = serializeCardPng(card)
    const back = parseCardPng(written, () => 'unused')
    expect(serializeCard(back)).toEqual(serializeCard(card))
  })

  it('replaces the existing card chunk rather than adding a second', () => {
    const card = parseCardPng(fixture('card-v2.png'), mint)
    const written = serializeCardPng({ ...card, name: 'Renamed' })
    expect(parseCardPng(written, mint).name).toBe('Renamed')
  })

  it('refuses a card with no PNG avatar rather than inventing a portrait', () => {
    const card = parseCard(json('card-v2.json'), mint)
    expect(() => serializeCardPng(card)).toThrow(/has no PNG avatar, so it can only be exported as JSON/)
  })

  it('says what was wrong with a PNG carrying no card', () => {
    const bare = fixture('card-v2.png')
    expect(() => parseCardPng(bare.slice(0, 40), mint)).toThrow(/malformed PNG/)
  })
})

describe('world info', () => {
  it('orders entries by insertion_order, then by document index', () => {
    const book = parseLorebook(json('world-info.json'), 'kelmarrow', 'Kelmarrow')
    expect(book.entries.map(entry => entry.insertionOrder)).toEqual([5, 20, 20])
    expect(book.entries.map(entry => String(entry.id))).toEqual(['1', '0', '2'])
  })

  it('reads the world-info `enable` spelling as the record\'s `enabled`', () => {
    const book = parseLorebook(json('world-info.json'), 'kelmarrow', 'Kelmarrow')
    expect(book.entries.map(entry => entry.enabled)).toEqual([true, true, false])
  })

  it('round-trips the document, keeping each entry at its own index', () => {
    const document = json('world-info.json')
    const back = serializeLorebook(parseLorebook(document, 'kelmarrow', 'Kelmarrow'))
    expect(Object.keys(back.entries).sort()).toEqual(['0', '1', '2'])
    for (const [index, entry] of Object.entries(back.entries)) {
      const original = (document as WorldShape).entries[index]!
      for (const [key, value] of Object.entries(original)) {
        if (key === 'extensions' || key === 'enable' || key === 'enabled') continue
        expect(entry[key]).toEqual(value)
      }
    }
  })

  it('rejects a document whose entries are not an index-keyed object', () => {
    expect(() => parseLorebook({ entries: [] }, 'x', 'X'))
      .toThrow(/`entries` must be an object keyed by index/)
  })
})

interface CardShape { spec: string; spec_version: string; data: Record<string, unknown> }
interface WorldShape { entries: Record<string, Record<string, unknown>> }

/**
 * The fixture document as it looks after a trip through the library: identical
 * except for the one namespaced extensions member this harness adds, which is
 * exactly the field the format reserves for a tool to use.
 */
function withOurKey(document: unknown, id: string): CardShape {
  const shape = document as CardShape
  const extensions = { ...shape.data['extensions'] as Record<string, unknown> }
  return {
    ...shape,
    data: {
      ...shape.data,
      extensions: { ...extensions, [DSH_EXTENSION_KEY]: { id, initialScene: [] } },
    },
  }
}

/** The fixture document with extra unmapped members added to `data`. */
function withData(document: unknown, extra: Record<string, unknown>): CardShape {
  const shape = document as CardShape
  return { ...shape, data: { ...shape.data, ...extra } }
}

describe("a card's embedded character_book", () => {
  const bookOf = (name: string): unknown => embeddedBook(json(name))

  it('is found in a V3 card and absent from a V2 one', () => {
    expect(bookOf('card-v3.json')).not.toBeNull()
    expect(bookOf('card-v2.json')).toBeNull()
  })

  it('reads its entries out of an array, not an index-keyed object', () => {
    const book = parseCharacterBook(bookOf('card-v3.json'), 'teo-book', 'fallback')
    expect(book.name).toBe('Kelmarrow docks')
    expect(book.description).toBe('Places Teo will mention by name.')
    expect(book.entries.map(entry => entry.content))
      .toEqual(['Kelmarrow harbour silts up every spring.'])
    expect(book.entries[0]?.keys).toEqual(['harbour', 'kelmarrow'])
  })

  it('names itself after the card only when the book carries no name', () => {
    const book = parseCharacterBook({}, 'id', 'Teo Vance')
    expect(book.name).toBe('Teo Vance')
    expect(book.entries).toEqual([])
  })

  it('keeps the book-level members this harness does not model', () => {
    const book = parseCharacterBook(bookOf('card-v3.json'), 'teo-book', 'fallback')
    const back = serializeCharacterBook(book)
    expect(back['scan_depth']).toBe(4)
    expect(back['token_budget']).toBe(512)
    expect(back['recursive_scanning']).toBe(false)
  })

  it('round-trips through the library record without losing an entry field', () => {
    const source = bookOf('card-v3.json')
    const back = serializeCharacterBook(parseCharacterBook(source, 'teo-book', 'fallback'))
    const entries = back['entries'] as Record<string, unknown>[]
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      keys: ['harbour', 'kelmarrow'],
      content: 'Kelmarrow harbour silts up every spring.',
      enabled: true,
      insertion_order: 10,
    })
  })

  it('is replaced by the linked lorebook when export is given one', () => {
    const card = parseCard(json('card-v3.json'), mint)
    const book = parseCharacterBook(bookOf('card-v3.json'), 'teo-book', 'fallback')
    book.entries[0]!.content = 'The harbour was dredged last autumn.'
    const back = serializeCard(card, book)
    const entries = (back.data['character_book'] as Record<string, unknown>)['entries'] as Record<string, unknown>[]
    expect(entries[0]?.['content']).toBe('The harbour was dredged last autumn.')
  })

  it('leaves the arrival copy in place when export is given no lorebook', () => {
    const document = json('card-v3.json') as { data: Record<string, unknown> }
    const back = serializeCard(parseCard(document, mint))
    expect(back.data['character_book']).toEqual(document.data['character_book'])
  })

  it('carries the lorebook link across a card round-trip', () => {
    const card = parseCard(json('card-v3.json'), mint)
    expect(linkedLorebookId(card)).toBeNull()
    const linked = { ...card, extensions: { ...card.extensions, [DSH_EXTENSION_KEY]: { ...card.extensions[DSH_EXTENSION_KEY] as object, lorebookId: 'teo-book' } } }
    expect(linkedLorebookId(parseCard(serializeCard(linked), mint))).toBe('teo-book')
  })
})
