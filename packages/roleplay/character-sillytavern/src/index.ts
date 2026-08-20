/**
 * SillyTavern interchange for the character library: read the V2/V3 card and
 * world-info formats the roleplay community already uses, and write them back
 * without dropping a field.
 *
 * The codec is pure and exported on its own — bytes to record and back, with
 * no storage access — so its round-trip is testable against a document rather
 * than against a running library. This module adds the service that joins it
 * to `ctx.characterLibrary` and the `@Remote` methods the browser calls.
 *
 * The Remotes live here rather than on the library service because the
 * dependency runs one way: this package knows what a character card is, and
 * the library does not know this format exists.
 * @module @deepseek-ai/dsh-roleplay-character-sillytavern
 */

import { Context } from '@deepseek-ai/cordis'
import { CharacterId, LorebookId } from '@deepseek-ai/dsh-roleplay-character'
import type { CharacterCard, CharacterCardInput, Lorebook } from '@deepseek-ai/dsh-roleplay-character'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { embeddedBook, linkedLorebookId, parseCard, serializeCard } from './card.ts'
import { parseCharacterBook, parseLorebook, serializeLorebook } from './lorebook.ts'
import { cardDocumentFromPng, parseCardPng, serializeCardPng } from './png.ts'
import { DSH_EXTENSION_KEY } from './types.ts'
import type { CardExportFormat, ExportedFile } from './types.ts'

export type * from './types.ts'
export { CARD_SPECS, DSH_EXTENSION_KEY } from './types.ts'
export { embeddedBook, linkedLorebookId, parseCard, serializeCard } from './card.ts'
export {
  parseCharacterBook,
  parseLorebook,
  serializeCharacterBook,
  serializeLorebook,
} from './lorebook.ts'
export { cardDocumentFromPng, fromDataUri, parseCardPng, serializeCardPng, toDataUri } from './png.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    characterCodec: CharacterInterchangeService
  }
}

/** Cordis plugin name. */
export const name = 'roleplay-character-sillytavern'

/**
 * Collapse a display name into a library identity: lowercase, non-alphanumeric
 * runs to single hyphens, trimmed. A name with nothing usable in it falls back
 * to a fixed stem, and the caller's uniqueness pass appends a suffix.
 * @param name - the record's display name.
 * @returns the identity stem.
 */
export function slugify(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return slug.length === 0 ? 'imported' : slug
}

/**
 * The first identity in the `stem`, `stem-2`, `stem-3` sequence that nothing
 * already uses. Importing the same card twice therefore adds a second record
 * rather than overwriting the first, which is what a person expects from an
 * import and cannot be undone if it were wrong.
 * @param stem - the identity stem.
 * @param taken - whether an identity is already in use.
 * @returns the free identity.
 */
export function freeId(stem: string, taken: (id: string) => boolean): string {
  if (!taken(stem)) return stem
  for (let suffix = 2; ; suffix++) {
    const candidate = `${stem}-${suffix}`
    if (!taken(candidate)) return candidate
  }
}

/**
 * Read one base64 payload as UTF-8 JSON.
 * @param base64 - the payload as the browser sent it.
 * @param label - the document kind, used in the failure message.
 * @returns the parsed document.
 */
function jsonOf(base64: string, label: string): unknown {
  let text: string
  try {
    text = Buffer.from(base64, 'base64').toString('utf8')
  } catch (error: unknown) {
    throw new TypeError(`malformed ${label}: payload is not base64 (${messageOf(error)})`)
  }
  try {
    return JSON.parse(text)
  } catch (error: unknown) {
    throw new TypeError(`malformed ${label}: not valid JSON (${messageOf(error)})`)
  }
}

/**
 * The message a failure should carry.
 * @param error - the thrown value.
 * @returns its message.
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * The SillyTavern interchange service: the browser's import and export verbs
 * over the shared codec and the character library.
 */
export class CharacterInterchangeService extends TypertRemoteService {
  static inject = ['characterLibrary']

  /**
   * @param ctx - Host context carrying the character library.
   */
  constructor(ctx: Context) {
    super(ctx, 'characterCodec')
  }

  /**
   * Import one character card from a JSON or PNG payload and store it.
   *
   * The stored identity comes from the card itself when this harness exported
   * it, and otherwise from its name, so re-importing a card this library
   * already holds updates that record while importing a foreign card of the
   * same name adds a second one.
   * @param base64 - the file's bytes, base64-encoded.
   * @param format - which of the two file kinds the payload is.
   * @returns the stored card.
   */
  @Remote('importCard')
  async importCard(base64: string, format: CardExportFormat): Promise<CharacterCard> {
    const mintId = (name: string): string =>
      freeId(slugify(name), candidate =>
        this.ctx.characterLibrary.peekCharacter(CharacterId(candidate)) !== null)
    let document: unknown
    let parsed: CharacterCardInput
    if (format === 'png') {
      const bytes = bytesOf(base64, 'character card PNG')
      document = cardDocumentFromPng(bytes)
      parsed = parseCardPng(bytes, mintId)
    } else {
      document = jsonOf(base64, 'character card')
      parsed = parseCard(document, mintId)
    }
    return await this.ctx.characterLibrary.putCharacter(await this.withEmbeddedBook(parsed, document))
  }

  /**
   * Store a card's embedded `character_book` as a library lorebook and link
   * the card to it.
   *
   * The link is what makes the book selectable for a session, and what makes
   * a later export write the library's copy rather than the one the card
   * arrived with. A card that already names a lorebook updates that record
   * instead of adding a second one, on the same rule the card's own identity
   * follows — so re-importing a card this library exported does not multiply
   * its book.
   * @param card - the parsed card.
   * @param document - the card document it was parsed from.
   * @returns the card, linked to the stored lorebook when it carried one.
   */
  private async withEmbeddedBook(
    card: CharacterCardInput,
    document: unknown,
  ): Promise<CharacterCardInput> {
    const source = embeddedBook(document)
    if (source === null) return card
    const linked = linkedLorebookId(card)
    const id = linked ?? freeId(slugify(card.name), candidate =>
      this.ctx.characterLibrary.peekLorebook(LorebookId(candidate)) !== null)
    await this.ctx.characterLibrary.putLorebook(parseCharacterBook(source, id, card.name))
    return {
      ...card,
      extensions: {
        ...card.extensions,
        [DSH_EXTENSION_KEY]: {
          ...card.extensions[DSH_EXTENSION_KEY] as Record<string, never>,
          lorebookId: id,
        },
      },
    }
  }

  /**
   * The library lorebook a card is linked to.
   * @param card - the stored card.
   * @returns the lorebook, or undefined when the card names none or the named one is gone.
   */
  private linkedLorebook(card: CharacterCard): Lorebook | undefined {
    const id = linkedLorebookId(card)
    if (id === null) return undefined
    return this.ctx.characterLibrary.peekLorebook(LorebookId(id)) ?? undefined
  }

  /**
   * Write one stored card out.
   * @param id - the card's identity.
   * @param format - `json` for any card; `png` only for a card with a PNG avatar.
   * @returns the file for the browser to save.
   */
  @Remote('exportCard')
  exportCard(id: CharacterId, format: CardExportFormat): ExportedFile {
    const card = this.ctx.characterLibrary.peekCharacter(id)
    if (card === null) throw new TypeError(`no character card '${id}' in the library`)
    const book = this.linkedLorebook(card)
    if (format === 'png') {
      return {
        filename: `${slugify(card.name)}.png`,
        mediaType: 'image/png',
        base64: Buffer.from(serializeCardPng(card, book)).toString('base64'),
      }
    }
    return {
      filename: `${slugify(card.name)}.json`,
      mediaType: 'application/json',
      base64: Buffer.from(JSON.stringify(serializeCard(card, book), null, 2), 'utf8').toString('base64'),
    }
  }

  /**
   * Import one world-info lorebook and store it.
   * @param base64 - the file's bytes, base64-encoded.
   * @param name - the display name to store it under; the format carries none.
   * @returns the stored lorebook.
   */
  @Remote('importLorebook')
  async importLorebook(base64: string, name: string): Promise<Lorebook> {
    const id = freeId(slugify(name), candidate =>
      this.ctx.characterLibrary.peekLorebook(LorebookId(candidate)) !== null)
    return await this.ctx.characterLibrary.putLorebook(
      parseLorebook(jsonOf(base64, 'world info'), id, name),
    )
  }

  /**
   * Write one stored lorebook out.
   * @param id - the lorebook's identity.
   * @returns the file for the browser to save.
   */
  @Remote('exportLorebook')
  exportLorebook(id: LorebookId): ExportedFile {
    const lorebook = this.ctx.characterLibrary.peekLorebook(id)
    if (lorebook === null) throw new TypeError(`no lorebook '${id}' in the library`)
    return {
      filename: `${slugify(lorebook.name)}.json`,
      mediaType: 'application/json',
      base64: Buffer.from(JSON.stringify(serializeLorebook(lorebook), null, 2), 'utf8').toString('base64'),
    }
  }
}

/**
 * Decode one base64 payload into bytes.
 * @param base64 - the payload as the browser sent it.
 * @param label - the file kind, used in the failure message.
 * @returns the bytes.
 */
function bytesOf(base64: string, label: string): Uint8Array {
  const bytes = new Uint8Array(Buffer.from(base64, 'base64'))
  if (bytes.length === 0) throw new TypeError(`malformed ${label}: payload is empty`)
  return bytes
}

export default CharacterInterchangeService
