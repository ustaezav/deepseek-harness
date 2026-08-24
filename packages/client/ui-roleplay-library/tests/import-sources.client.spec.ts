/**
 * What a drop or a paste is taken to have carried. The rule that matters is
 * that ordinary copied prose is ignored rather than reported as a failed
 * import: a person pastes into this page by accident, and an error notice for
 * that would train them to ignore real ones.
 */
import { describe, expect, it } from 'vitest'
import { looksLikeJson, payloadFromTransfer } from '../src/client/import-sources.ts'

/** A stand-in for the transfer object a drop or paste event carries. */
function transfer(files: File[], text = ''): DataTransfer {
  return {
    files: { item: (index: number) => files[index] ?? null, length: files.length },
    getData: () => text,
  } as unknown as DataTransfer
}

const card = new File(['{}'], 'mira.json', { type: 'application/json' })

describe('looksLikeJson', () => {
  it('accepts a document, ignoring the whitespace an editor copied with it', () => {
    expect(looksLikeJson('  \n{"name":"Mira"}')).toBe(true)
    expect(looksLikeJson('[]')).toBe(true)
  })

  it('rejects prose, which is what an accidental paste carries', () => {
    expect(looksLikeJson('Mira is still angry about the pendant')).toBe(false)
    expect(looksLikeJson('')).toBe(false)
  })
})

describe('payloadFromTransfer', () => {
  it('carries nothing when the event carried no transfer at all', () => {
    expect(payloadFromTransfer(null)).toBeUndefined()
  })

  it('prefers the file, which is the thing a person dragged', () => {
    expect(payloadFromTransfer(transfer([card], '{"decoy":true}')))
      .toEqual({ kind: 'file', file: card })
  })

  it('takes JSON text when no file came with it', () => {
    expect(payloadFromTransfer(transfer([], '{"name":"Mira"}')))
      .toEqual({ kind: 'text', text: '{"name":"Mira"}' })
  })

  it('ignores a paste of ordinary text rather than failing an import on it', () => {
    expect(payloadFromTransfer(transfer([], 'just some notes'))).toBeUndefined()
  })
})
