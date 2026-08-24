/**
 * Slot contract of the character library: the injected face each of the two
 * registrations receives, and the composed component props. Both target slots
 * are declared elsewhere (ui-sidebar's foot and ui-layout's frame overlay), so
 * this package declares no slot of its own.
 */
import type { InjectFace, PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls ui-sidebar's SlotMap merge (the footer-action entry).
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
// Type-only: pulls ui-layout's SlotMap merge (the frame overlay entry).
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {
  CharacterCard,
  CharacterCardInput,
  CharacterMemory,
  Lorebook,
} from '@deepseek-ai/dsh-roleplay-character/types'
import type {
  CardExportFormat,
  ExportedFile,
} from '@deepseek-ai/dsh-roleplay-character-sillytavern/types'
import type { createLibraryStore } from './store.ts'
import type { OpeningPickerInjected } from './opening-slots.ts'

/** The library store handle, as the two registrations share it. */
export type LibraryStore = ReturnType<typeof createLibraryStore>

export type { CardExportFormat, ExportedFile }

/** The memory-injection ceilings, read from the Host rather than hardcoded here. */
export interface MemoryCeilings {
  /** How many memories one character block may carry before a selection fails. */
  maxInjectedMemories: number
  /** How many characters of rendered memory text one block may carry. */
  maxInjectedChars: number
}

/**
 * The library operations this plugin needs from the Host.
 *
 * Each is a plain callback over the generated Remote, resolved in the apply
 * closure. A rejected promise is a failed operation; the components turn it
 * into a visible message rather than swallowing it, because a save that
 * silently did nothing is the worst outcome an editor can have.
 */
export interface LibraryInjected extends OpeningPickerInjected {
  /** Read every stored card, already ordered by the Host. */
  listCharacters: () => Promise<CharacterCard[]>
  /** Create or replace one card. */
  putCharacter: (card: CharacterCardInput) => Promise<CharacterCard>
  /** Delete one card by id. */
  deleteCharacter: (id: string) => Promise<void>
  /** Read every stored lorebook, already ordered by the Host. */
  listLorebooks: () => Promise<Lorebook[]>
  /** Create or replace one lorebook. */
  putLorebook: (lorebook: Lorebook) => Promise<Lorebook>
  /** Delete one lorebook by id. */
  deleteLorebook: (id: string) => Promise<void>
  /** Every memory one character owns, oldest first. */
  listMemories: (characterId: string) => Promise<CharacterMemory[]>
  /** Delete one memory permanently; there is no soft delete and no restore. */
  deleteMemory: (id: string) => Promise<void>
  /**
   * The configured injection ceilings, so the list can show how close a
   * character is to a selection that fails outright.
   */
  memoryCeilings: () => Promise<MemoryCeilings>
  /** Mint an id for a record or row the person is creating now. */
  newId: () => string
  /**
   * Read one SillyTavern character-card file into the library. The Host owns
   * the identity: a card this library exported returns to its own record, and
   * a foreign card takes a free identity derived from its name.
   */
  importCard: (base64: string, format: CardExportFormat) => Promise<void>
  /** Write one stored card out for the browser to save. */
  exportCard: (id: string, format: CardExportFormat) => Promise<ExportedFile>
  /** Read one SillyTavern world-info file into the library under the given name. */
  importLorebook: (base64: string, name: string) => Promise<void>
  /** Write one stored lorebook out for the browser to save. */
  exportLorebook: (id: string) => Promise<ExportedFile>
  hooks: {
    /** The pinned card ids in pin order, bound as usePins. */
    pins: SnapshotStore<readonly string[]>
  }
  /** Pin or unpin one card, so the sidebar section gains or loses its row. */
  togglePin: (id: string) => void
  /**
   * Start playing one card: select it for a session and open that session.
   * The current session is reused when it is still blank, so choosing a
   * character from an untouched screen does not leave an empty session behind.
   * Closing the page is the caller's, because only the page has one to close.
   */
  playCharacter: (id: string) => Promise<void>
}

/** One pinned card, reduced to what a sidebar row draws. */
export interface PinnedCard {
  /** The card's id, handed back to the apply callback. */
  id: string
  /** Display name, and the rail tooltip. */
  name: string
  /** Optional avatar `data:` URI. */
  avatar?: string
}

/** Registration-side face of the pinned section: the pin set and the one write it makes. */
export interface PinnedSectionInjected {
  hooks: {
    /** The pinned ids in pin order, bound as usePins. */
    pins: SnapshotStore<readonly string[]>
  }
  /** Read every stored card, so a pinned id can resolve to a name and a portrait. */
  listCharacters: () => Promise<PinnedCard[]>
  /**
   * Start playing this card: select it for a session and open that session,
   * reusing the current one while it is still blank. Its other selections are
   * left alone, so a row click never drops a lorebook or an override.
   */
  playCharacter: (id: string) => Promise<void>
}

/** Full props of the pinned sidebar section. */
export type PinnedSectionProps =
  PropsRuntime<'sidebar.sections'>
  & InjectFace<PinnedSectionInjected>
  & PropsLocale<'roleplayLibrary'>

/** Full props of the sidebar entry: column state, the shared store, and the copy. */
export type LibraryLauncherProps =
  PropsRuntime<'sidebar.footer.action'>
  & PropsStore<LibraryStore>
  & PropsLocale<'roleplayLibrary'>

/** Full props of the overlay page: the shared store, the Host callbacks, and the copy. */
export type LibraryOverlayProps =
  PropsRuntime<'shell.overlay'>
  & PropsStore<LibraryStore>
  & InjectFace<LibraryInjected>
  & PropsLocale<'roleplayLibrary'>

/**
 * The framework's translate seat for this namespace, named once so the
 * package's leaf components can take it as a plain prop instead of each
 * re-deriving the locale share.
 */
export type Translate = LibraryOverlayProps['t']
