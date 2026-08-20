/**
 * Dialogue-run scanning for the roleplay render mode. Quoted speech is not
 * markdown, so it never enters a grammar: these pure functions find the
 * quote marks inside one block's inline text and pair them, and `render.tsx`
 * wraps the paired runs. Scope is straight double quotes and the CJK corner
 * brackets; smart quotes, guillemets, and single quotes stay literal, so an
 * apostrophe can never open a run.
 */

/** A quote character found in inline text. */
export interface QuoteMark {
  /** The character exactly as authored. */
  readonly mark: string
  /** The character closing a run this mark opens; null for a close-only bracket. */
  readonly closer: string | null
}

const CLOSERS = new Map([['"', '"'], ['「', '」'], ['『', '』']])
const MARKS = new Set(['"', '「', '」', '『', '』'])

/**
 * Split one inline text value into its literal runs and the quote marks between them.
 * @param value - Authored text of a single mdast text node.
 * @returns Literal strings and marks in source order; adjacent marks yield no empty string between them.
 */
export function splitQuoteMarks(value: string): (string | QuoteMark)[] {
  const parts: (string | QuoteMark)[] = []
  let from = 0
  for (let at = 0; at < value.length; at += 1) {
    const char = value.slice(at, at + 1)
    if (!MARKS.has(char)) continue
    if (at > from) parts.push(value.slice(from, at))
    parts.push({ mark: char, closer: CLOSERS.get(char) ?? null })
    from = at + 1
  }
  if (from < value.length) parts.push(value.slice(from))
  return parts
}

/**
 * Pair opening marks with their closing marks across one block's inline sequence.
 * A mark opened while another run is open is literal text, and a run left open at
 * the end of the block is dropped — a quote still streaming in renders plain until
 * its closer arrives, rather than flickering a half-open span.
 * @param marks - One entry per atom of the inline sequence, null where the atom is not a mark.
 * @returns Closing atom index keyed by opening atom index, for closed runs only.
 */
export function matchDialogueRuns(marks: readonly (QuoteMark | null)[]): Map<number, number> {
  const runs = new Map<number, number>()
  let open: { at: number; closer: string } | null = null
  for (const [index, mark] of marks.entries()) {
    if (mark === null) continue
    if (open === null) {
      if (mark.closer !== null) open = { at: index, closer: mark.closer }
      continue
    }
    if (mark.mark === open.closer) {
      runs.set(open.at, index)
      open = null
    }
  }
  return runs
}
