/**
 * Ambient declarations for the three untyped PNG chunk packages. They are
 * CommonJS modules with no bundled types and no `@types/` package; these
 * declarations state the exact surface this codec uses and nothing more, so a
 * change in how they are called fails at compile time rather than at runtime.
 * @module @deepseek-ai/dsh-roleplay-character-sillytavern/png-modules
 */

/** One raw PNG chunk: its four-character type and its payload bytes. */
interface PngChunk {
  name: string
  data: Uint8Array
}

declare module 'png-chunks-extract' {
  /**
   * Split a PNG byte stream into its chunks.
   * @param data - the whole PNG file.
   * @returns every chunk in file order.
   */
  export default function extractChunks(data: Uint8Array): PngChunk[]
}

declare module 'png-chunks-encode' {
  /**
   * Reassemble a PNG byte stream from chunks.
   * @param chunks - the chunks in file order, including IHDR and IEND.
   * @returns the whole PNG file.
   */
  export default function encodeChunks(chunks: PngChunk[]): Uint8Array
}

declare module 'png-chunk-text' {
  /**
   * Read one tEXt chunk's keyword and value.
   * @param data - the chunk's payload bytes.
   * @returns the decoded keyword and text.
   */
  export function decode(data: Uint8Array): { keyword: string; text: string }
  /**
   * Build one tEXt chunk.
   * @param keyword - the chunk keyword.
   * @param text - the chunk text.
   * @returns the chunk, ready for `png-chunks-encode`.
   */
  export function encode(keyword: string, text: string): PngChunk
}
