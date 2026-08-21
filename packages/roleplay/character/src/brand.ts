/** Character-library identifier brands. @module @deepseek-ai/dsh-roleplay-character/brand */

import type { Branded } from '@deepseek-ai/dsh-brand'

/** Opaque identity of one stored character card; also its storage key. */
export type CharacterId = Branded<'CharacterId'>

/**
 * Brand a character-card identity minted by an author or carried by an import.
 * @param value - opaque non-empty identity string.
 * @returns the same string, branded; no validation is performed.
 */
export function CharacterId(value: string): CharacterId {
  return value as CharacterId
}

/** Opaque identity of one stored lorebook; also its storage key. */
export type LorebookId = Branded<'LorebookId'>

/**
 * Brand a lorebook identity minted by an author or carried by an import.
 * @param value - opaque non-empty identity string.
 * @returns the same string, branded; no validation is performed.
 */
export function LorebookId(value: string): LorebookId {
  return value as LorebookId
}

/** Opaque identity of one lorebook entry, unique within its own lorebook. */
export type LorebookEntryId = Branded<'LorebookEntryId'>

/**
 * Brand a lorebook-entry identity.
 * @param value - opaque non-empty identity string.
 * @returns the same string, branded; no validation is performed.
 */
export function LorebookEntryId(value: string): LorebookEntryId {
  return value as LorebookEntryId
}

/** Opaque identity of one stored character memory; also its storage key. */
export type MemoryId = Branded<'MemoryId'>

/**
 * Brand a memory identity minted by the extraction apply path.
 * @param value - opaque non-empty identity string.
 * @returns the same string, branded; no validation is performed.
 */
export function MemoryId(value: string): MemoryId {
  return value as MemoryId
}
