/**
 * The pinned-character set: which cards the sidebar keeps one click away.
 *
 * A browser preference, not model-visible state — pinning changes no request
 * and appends nothing to a session log, so it belongs neither in the session
 * log nor in the `roleplay` storage domain. Persistence is the snapshot store's
 * own localStorage arm, which is per browser and needs no host namespace; a
 * storage failure only disables persistence, so a private-mode window still
 * pins for the life of the tab.
 */
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'

/** localStorage key holding the pinned ids. */
const PERSIST_NAME = 'dsh.roleplay.pinnedCharacters'

/** The pinned character ids, in the order they were pinned. */
export type PinnedCharacters = readonly string[]

/**
 * Create the pin store, restoring any previously pinned ids.
 * @returns a snapshot store the sidebar section and the library page share.
 */
export function createPinStore(): SnapshotStore<PinnedCharacters> {
  return createSnapshotStore<PinnedCharacters>([], { persist: { name: PERSIST_NAME } })
}

/**
 * Add or remove one id, preserving pin order for the ids that stay.
 * @param pinned - the current set.
 * @param id - the card being toggled.
 * @returns the next set.
 */
export function togglePin(pinned: PinnedCharacters, id: string): string[] {
  return pinned.includes(id) ? pinned.filter(pin => pin !== id) : [...pinned, id]
}
