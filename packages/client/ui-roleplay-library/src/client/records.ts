/**
 * What a stored record looks like to the surfaces that display it, and the
 * verbs they offer over it.
 *
 * Both tabs project their own record type down to this before rendering, so
 * the gallery and the list agree on what a record is without either one
 * knowing about character cards or lorebooks.
 */

/** One record's display data, projected by the caller from its own record type. */
export interface RecordRow {
  /** The record id, handed straight back to the row callbacks. */
  id: string
  /** Display name. */
  title: string
  /** Secondary line: the updated time, an entry count, whatever the tab has. */
  subtitle: string
  /** Optional avatar `data:` URI. */
  avatar?: string
}

/**
 * The verbs a record surface offers. `onPlay`, `pinned`, and `onTogglePin`
 * are absent for a table whose records are not played and have no sidebar
 * surface, which is what keeps the lorebook tab from offering actions that
 * would go nowhere.
 */
export interface RecordActions {
  /** Open this record in the editor. */
  onEdit: (id: string) => void
  /** Store a copy of this record under a new id. */
  onDuplicate: (id: string) => void
  /** Ask to delete this record; the confirmation is the caller's. */
  onDelete: (id: string) => void
  /**
   * Write one record out. The PNG format is offered only for a row that has
   * an avatar, because a card without one has no image to carry the card and
   * this harness will not invent a portrait for it.
   */
  onExport: (id: string, format: 'json' | 'png') => void
  /** Start playing one record, for a table whose records are played. */
  onPlay?: (id: string) => void
  /** The pinned ids, for a table whose records reach the sidebar. */
  pinned?: readonly string[]
  /** Pin or unpin one record; required exactly when `pinned` is given. */
  onTogglePin?: (id: string) => void
}

/**
 * Whether a row carries a portrait worth rendering.
 * @param row - the row to check.
 * @returns whether it has a non-empty avatar URI.
 */
export function hasAvatar(row: RecordRow): row is RecordRow & { avatar: string } {
  return row.avatar !== undefined && row.avatar.length > 0
}

/**
 * Grapheme splitter for {@link initialOf}. Held at module scope because the
 * gallery calls it once per tile and constructing one is not cheap.
 */
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/**
 * The letter standing in for a missing portrait.
 *
 * Split by grapheme rather than by code point: a name can open with an emoji,
 * a flag, or a base letter carrying combining marks, and any of those is one
 * character to the person who typed it and several to a bare spread.
 * @param title - the record's display name.
 * @returns its first character, or `?` for a record named nothing at all.
 */
export function initialOf(title: string): string {
  const trimmed = title.trim()
  if (trimmed.length === 0) return '?'
  return GRAPHEMES.segment(trimmed)[Symbol.iterator]().next().value?.segment ?? '?'
}
