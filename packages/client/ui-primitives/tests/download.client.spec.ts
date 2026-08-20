// @vitest-environment jsdom
/**
 * The browser save path: the two base64 conversions a file makes on its way
 * across the Remote boundary, and the anchor click that hands bytes to the
 * download manager. The conversions are the part that silently corrupts a
 * file when it is wrong, so they are exercised over bytes no text encoding
 * would survive.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { base64FromBytes, bytesFromBase64, downloadBlob } from '../src/download.ts'

afterEach(() => { vi.restoreAllMocks() })

describe('base64 conversions', () => {
  it('round-trips every byte value, including the ones no text encoding keeps', () => {
    const bytes = new Uint8Array(256)
    for (let index = 0; index < 256; index++) bytes[index] = index
    expect(bytesFromBase64(base64FromBytes(bytes))).toEqual(bytes)
  })

  it('round-trips an empty file', () => {
    expect(bytesFromBase64(base64FromBytes(new Uint8Array()))).toEqual(new Uint8Array())
  })

  it('decodes what the Host encoded, so a PNG signature survives the trip', () => {
    // The first eight bytes of every PNG; a reader that gets these wrong
    // rejects the file outright.
    const signature = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
    expect(base64FromBytes(signature)).toBe('iVBORw0KGgo=')
    expect(bytesFromBase64('iVBORw0KGgo=')).toEqual(signature)
  })
})

describe('downloadBlob', () => {
  it('clicks an anchor carrying the suggested filename, then releases the object URL', () => {
    const created: string[] = []
    const revoked: string[] = []
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
      const url = `blob:test-${created.length}`
      created.push(url)
      return url
    })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => { revoked.push(url) })
    const anchor = document.createElement('a')
    const click = vi.spyOn(anchor, 'click').mockImplementation(() => {})
    vi.spyOn(document, 'createElement').mockReturnValue(anchor)

    downloadBlob(new Uint8Array([1, 2, 3]), 'mira.png', 'image/png')

    expect(click).toHaveBeenCalledOnce()
    expect(anchor.download).toBe('mira.png')
    expect(anchor.getAttribute('href')).toBe(created[0])
    // The click is dispatched synchronously, so the browser already holds its
    // own reference by the time the URL is released.
    expect(revoked).toEqual(created)
  })
})
