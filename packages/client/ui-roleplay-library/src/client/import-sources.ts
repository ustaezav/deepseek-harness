/**
 * What a drop or a paste offered the library.
 *
 * The file picker is not the only way a card arrives: a person exporting from
 * another tool has the file in a folder, and a person reading a card on the
 * web has its JSON on the clipboard. Both reach the same Host import, so the
 * only thing that differs is how the bytes were handed over.
 *
 * This is a pure function of the transfer object so what a drop carried is
 * decidable in a test without a browser drag.
 */

/** Bytes offered to the library, however they arrived. */
export type ImportPayload =
  | { kind: 'file'; file: File }
  | { kind: 'text'; text: string }

/**
 * Whether text is worth handing to the card reader.
 *
 * A card is a JSON document, so text that does not open as one is ordinary
 * copied prose and must not become a failed import notice. The check reads the
 * first character only: what counts as a valid card is the Host's to say, and
 * a second opinion here would let the two disagree.
 * @param text - the dropped or pasted text.
 * @returns whether it looks like a JSON document.
 */
export function looksLikeJson(text: string): boolean {
  const trimmed = text.trim()
  return trimmed.startsWith('{') || trimmed.startsWith('[')
}

/**
 * What a drop or paste carried.
 *
 * Files win over text: dragging a card file also sets a text/uri-list on many
 * platforms, and a copied portrait arrives as a file while a copied card
 * arrives as text. Text that is not JSON is someone pasting into the page by
 * accident, and is ignored rather than reported as a failed import.
 * @param data - the event's `dataTransfer` or `clipboardData`.
 * @returns the payload to import, or undefined when it carried nothing usable.
 */
export function payloadFromTransfer(data: DataTransfer | null): ImportPayload | undefined {
  if (data === null) return undefined
  const file = data.files.item(0)
  if (file !== null) return { kind: 'file', file }
  const text = data.getData('text/plain')
  return looksLikeJson(text) ? { kind: 'text', text } : undefined
}
