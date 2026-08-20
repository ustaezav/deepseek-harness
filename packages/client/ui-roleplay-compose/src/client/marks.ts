/**
 * The three marks a user can put on part of their own turn, and what each one
 * becomes in the submitted message.
 *
 * A mark is a prefix, not a wrapper. The composer pipeline hands a trigger
 * source the span of the slash token alone, so a source can replace that token
 * and nothing else — wrapping text the user already typed is not reachable
 * from outside `dsh-client-ui-conversation`. A prefix says the same thing to
 * the model and reads unambiguously in the log, which is what the mark is for:
 * the user's own turn is rendered as literal text, so no mark was ever going to
 * change how the browser draws it.
 */

/** One mark's identity, as stored on the draft occurrence. */
export type MarkRef = 'dialogue' | 'action' | 'narration'

/** Every mark, in menu order. */
export const MARKS: readonly MarkRef[] = ['dialogue', 'action', 'narration']

const MODEL_TEXT: Record<MarkRef, string> = {
  dialogue: '[Dialogue] ',
  action: '[Action] ',
  narration: '[Narration] ',
}

/**
 * Whether a string names a mark this package owns.
 * @param ref - the occurrence's stored reference.
 * @returns true when it is one of {@link MARKS}.
 */
export function isMarkRef(ref: string): ref is MarkRef {
  return (MARKS as readonly string[]).includes(ref)
}

/**
 * The text one mark contributes to the submitted message.
 *
 * `dsh-roleplay-prompt`'s `inputMarks` section defines these three markers for
 * the model; changing a marker here without changing that paragraph ships a
 * label nothing can read.
 * @param ref - the mark.
 * @returns the literal prefix, trailing space included.
 * @throws RangeError when the reference names no mark, which means an
 * occurrence outlived the vocabulary that minted it.
 */
export function markModelText(ref: string): string {
  if (!isMarkRef(ref)) throw new RangeError(`roleplay marks: unknown mark '${ref}'`)
  return MODEL_TEXT[ref]
}

/**
 * The clipboard and persistence projection of one mark — what a copied draft
 * carries, and never the model form.
 * @param ref - the mark.
 * @returns the slash token that produced it.
 */
export function markClipboardText(ref: string): string {
  return `/${ref} `
}
