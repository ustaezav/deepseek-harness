/**
 * PNG card codec: read a character card out of a PNG's text chunks and write
 * one back in.
 *
 * A PNG card is an ordinary image whose card JSON rides in a `tEXt` chunk as
 * base64 — `chara` for V2 and `ccv3` for V3. The image is the card's avatar,
 * which is why an import keeps the whole file rather than only the chunk.
 *
 * Chunk parsing is left to `png-chunks-extract` / `png-chunks-encode` /
 * `png-chunk-text`: they are small, maintained, and doing it here would mean
 * owning a CRC implementation and its tests for no gain.
 * @module @deepseek-ai/dsh-roleplay-character-sillytavern/src/png
 */

import encodeChunks from 'png-chunks-encode'
import extractChunks from 'png-chunks-extract'
import { decode as decodeText, encode as encodeText } from 'png-chunk-text'
import type { CharacterCard, CharacterCardInput, Lorebook } from '@deepseek-ai/dsh-roleplay-character'
import { parseCard, serializeCard } from './card.ts'

/** The tEXt keywords a card may ride in, in the order a reader should prefer. */
const CARD_KEYWORDS = ['ccv3', 'chara'] as const

/** The `data:` prefix an avatar carrying a whole PNG file uses. */
const PNG_DATA_URI = 'data:image/png;base64,'

/**
 * Read every tEXt chunk out of a PNG, failing with what was wrong rather than
 * with whatever the chunk reader happened to throw.
 * @param bytes - the whole PNG file.
 * @returns the decoded text chunks, in file order.
 */
function textChunks(bytes: Uint8Array): { keyword: string; text: string }[] {
  let chunks
  try {
    chunks = extractChunks(bytes)
  } catch (error: unknown) {
    throw new TypeError(
      `malformed PNG: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  return chunks.filter(chunk => chunk.name === 'tEXt').map(chunk => decodeText(chunk.data))
}

/**
 * Parse one PNG character card.
 *
 * The whole file becomes the card's avatar, so a card imported from a PNG
 * still looks like itself and can be exported back to a PNG later.
 * @param bytes - the whole PNG file.
 * @param mintId - supplies an identity for a card that carries none, given its name.
 * @returns the card, with the image as its avatar.
 */
export function parseCardPng(bytes: Uint8Array, mintId: (name: string) => string): CharacterCardInput {
  return { ...parseCard(cardDocumentFromPng(bytes), mintId), avatar: toDataUri(bytes) }
}

/**
 * Read the card document out of a PNG's text chunks.
 *
 * Separate from {@link parseCardPng} so a caller that needs the document
 * itself — to reach a member the library models outside the card record, such
 * as an embedded `character_book` — reads it without a second decode path
 * that could disagree about which chunk carries the card.
 * @param bytes - the whole PNG file.
 * @returns the parsed card JSON.
 */
export function cardDocumentFromPng(bytes: Uint8Array): unknown {
  const chunks = textChunks(bytes)
  const carrier = CARD_KEYWORDS
    .map(keyword => chunks.find(chunk => chunk.keyword === keyword))
    .find(chunk => chunk !== undefined)
  if (carrier === undefined) {
    throw new TypeError(
      `not a character card PNG: no ${CARD_KEYWORDS.map(k => `\`${k}\``).join(' or ')} tEXt chunk`,
    )
  }
  try {
    return JSON.parse(Buffer.from(carrier.text, 'base64').toString('utf8'))
  } catch (error: unknown) {
    throw new TypeError(
      `malformed character card PNG: the \`${carrier.keyword}\` chunk is not base64 JSON `
      + `(${error instanceof Error ? error.message : String(error)})`,
    )
  }
}

/**
 * Serialize one library card into a PNG carrying it.
 *
 * The card's own avatar is the image. A card without one cannot be exported
 * this way — writing a placeholder would hand someone a card whose portrait
 * this harness invented — so the caller is told to export JSON instead.
 * @param card - the stored card.
 * @param book - the card's linked library lorebook, when it has one.
 * @returns the whole PNG file.
 */
export function serializeCardPng(card: CharacterCard | CharacterCardInput, book?: Lorebook): Uint8Array {
  const image = fromDataUri(card.avatar)
  if (image === null) {
    throw new TypeError(
      `character card "${card.name}" has no PNG avatar, so it can only be exported as JSON`,
    )
  }
  const document = serializeCard(card, book)
  const keyword = document.spec === 'chara_card_v3' ? 'ccv3' : 'chara'
  const text = Buffer.from(JSON.stringify(document), 'utf8').toString('base64')
  const kept = extractChunks(image)
    .filter(chunk => chunk.name !== 'tEXt'
      || !(CARD_KEYWORDS as readonly string[]).includes(decodeText(chunk.data).keyword))
  // The card chunk goes immediately before IEND, which must stay last.
  const end = kept.length - 1
  return encodeChunks([...kept.slice(0, end), encodeText(keyword, text), ...kept.slice(end)])
}

/**
 * The `data:` URI form of one PNG file, which is how an avatar is stored.
 * @param bytes - the whole PNG file.
 * @returns the URI.
 */
export function toDataUri(bytes: Uint8Array): string {
  return PNG_DATA_URI + Buffer.from(bytes).toString('base64')
}

/**
 * The PNG bytes behind an avatar, when it carries a PNG at all.
 * @param avatar - the stored avatar, if any.
 * @returns the bytes, or `null` when the avatar is absent or not a PNG data URI.
 */
export function fromDataUri(avatar: string | undefined): Uint8Array | null {
  if (avatar === undefined || !avatar.startsWith(PNG_DATA_URI)) return null
  return new Uint8Array(Buffer.from(avatar.slice(PNG_DATA_URI.length), 'base64'))
}
