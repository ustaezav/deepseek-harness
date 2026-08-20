/**
 * Hand bytes to the browser's download manager.
 *
 * The mechanism is the anchor-with-`download` one the Session export path
 * already uses; this helper differs only in that the bytes are in hand rather
 * than behind a Host URL, so it mints an object URL and revokes it once the
 * click has been dispatched.
 */

/**
 * Save one in-memory file under a suggested name.
 * @param bytes - the file's contents.
 * @param filename - the suggested download filename, including its extension.
 * @param mediaType - IANA media type for the blob.
 */
export function downloadBlob(bytes: Uint8Array, filename: string, mediaType: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mediaType }))
  try {
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.click()
  } finally {
    // The click has been dispatched synchronously, so the browser has already
    // taken its own reference to the object URL.
    URL.revokeObjectURL(url)
  }
}

/**
 * Decode a base64 payload into bytes, which is how a file crosses the Remote
 * boundary — the wire is JSON and cannot carry a byte array.
 * @param base64 - the payload.
 * @returns the bytes.
 */
export function bytesFromBase64(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/**
 * Encode bytes as base64, for sending a picked file to the Host.
 * @param bytes - the file's contents.
 * @returns the base64 payload.
 */
export function base64FromBytes(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}
