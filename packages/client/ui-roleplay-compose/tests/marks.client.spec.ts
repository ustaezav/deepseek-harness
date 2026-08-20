/**
 * The mark vocabulary itself. The model forms are the contract between this
 * package and `dsh-roleplay-prompt`'s inputMarks section: a marker changed on
 * one side without the other ships a label nothing can read, so they are pinned
 * literally here.
 */
import { describe, expect, it } from 'vitest'
import { MARKS, isMarkRef, markClipboardText, markModelText } from '../src/client/marks.ts'

describe('roleplay input marks', () => {
  it('offers exactly the three marks the prompt section defines', () => {
    expect(MARKS).toEqual(['dialogue', 'action', 'narration'])
  })

  it('produces the marker the model is taught to read', () => {
    expect(MARKS.map(markModelText)).toEqual(['[Dialogue] ', '[Action] ', '[Narration] '])
  })

  it('keeps the clipboard projection the slash token, so a copied draft pastes back as input', () => {
    expect(markClipboardText('dialogue')).toBe('/dialogue ')
  })

  it('refuses an occurrence that outlived the vocabulary that minted it', () => {
    expect(isMarkRef('whisper')).toBe(false)
    expect(() => markModelText('whisper')).toThrow(/unknown mark 'whisper'/u)
  })
})
