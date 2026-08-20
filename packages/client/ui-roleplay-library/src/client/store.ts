/**
 * The library's viewing store: whether the page is open, which tab it shows,
 * the record currently being edited, and any pending destructive action.
 *
 * Records themselves are NOT here. They are business data owned by the Host
 * and read through the injected Remote callbacks; only what a person is
 * currently looking at and typing lives in this store, because that is what
 * has to survive a remount of the overlay component.
 *
 * Module level exports the factory only — a module-level handle would pin the
 * store identity across plugin reloads.
 */
import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-runtime/client'
import type { CharacterCardInput, Lorebook } from '@deepseek-ai/dsh-roleplay-character/types'

/** Which half of the library the page is showing. */
export type LibraryTab = 'characters' | 'lorebooks'

/** A record whose deletion is awaiting confirmation. */
export interface PendingDelete {
  /** Which table the record belongs to. */
  kind: LibraryTab
  /** The record's id, passed straight back to the delete callback. */
  id: string
  /** The record's display name, so the confirmation can say what is lost. */
  name: string
}

/**
 * The editor's working copy. A draft is the whole record: partial editing
 * would need merge rules against a record that may have changed underneath,
 * and the library has no concurrent-edit story to justify them.
 */
type LibraryState = {
  open: boolean
  tab: LibraryTab
  characterDraft: CharacterCardInput | null
  lorebookDraft: Lorebook | null
  pendingDelete: PendingDelete | null
}

/**
 * Annotation twin of the actions literal below (the export needs a declared
 * return type); drift fails assignability at the defineStore call.
 */
type LibraryActions = {
  open: (draft: LibraryState) => void
  close: (draft: LibraryState) => void
  setTab: (draft: LibraryState, tab: LibraryTab) => void
  editCharacter: (draft: LibraryState, card: CharacterCardInput) => void
  patchCharacter: (draft: LibraryState, patch: Partial<CharacterCardInput>) => void
  closeCharacter: (draft: LibraryState) => void
  editLorebook: (draft: LibraryState, lorebook: Lorebook) => void
  patchLorebook: (draft: LibraryState, patch: Partial<Lorebook>) => void
  closeLorebook: (draft: LibraryState) => void
  requestDelete: (draft: LibraryState, pending: PendingDelete) => void
  cancelDelete: (draft: LibraryState) => void
}

/**
 * Create the library viewing store handle.
 * @returns the store handle (spec + type + identity + factory in one).
 */
export function createLibraryStore(): EngineStoreHandle<LibraryState, LibraryActions> {
  return defineStore({
    init: (): LibraryState => ({
      open: false,
      tab: 'characters',
      characterDraft: null,
      lorebookDraft: null,
      pendingDelete: null,
    }),
    actions: {
      open: (d) => { d.open = true },
      // Closing discards every in-flight editing state. The overlay is not a
      // route and does not survive a reload, so keeping a draft alive behind a
      // closed page would promise a persistence this surface does not have.
      close: (d) => {
        d.open = false
        d.characterDraft = null
        d.lorebookDraft = null
        d.pendingDelete = null
      },
      setTab: (d, tab: LibraryTab) => {
        d.tab = tab
        d.characterDraft = null
        d.lorebookDraft = null
      },
      editCharacter: (d, card: CharacterCardInput) => {
        d.characterDraft = card
        d.lorebookDraft = null
      },
      patchCharacter: (d, patch: Partial<CharacterCardInput>) => {
        if (d.characterDraft === null) return
        d.characterDraft = { ...d.characterDraft, ...patch }
      },
      closeCharacter: (d) => { d.characterDraft = null },
      editLorebook: (d, lorebook: Lorebook) => {
        d.lorebookDraft = lorebook
        d.characterDraft = null
      },
      patchLorebook: (d, patch: Partial<Lorebook>) => {
        if (d.lorebookDraft === null) return
        d.lorebookDraft = { ...d.lorebookDraft, ...patch }
      },
      closeLorebook: (d) => { d.lorebookDraft = null },
      requestDelete: (d, pending: PendingDelete) => { d.pendingDelete = pending },
      cancelDelete: (d) => { d.pendingDelete = null },
    },
  })
}
