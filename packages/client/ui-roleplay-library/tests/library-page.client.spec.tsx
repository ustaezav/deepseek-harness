// @vitest-environment jsdom
/**
 * The sidebar entry and the library page as a person uses them: the page is
 * absent until the entry opens it, it reads records when it opens, a
 * destructive action does not reach the Host until it is confirmed, and a
 * failed operation says what the Host said rather than disappearing.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { CharacterCard, Lorebook } from '@deepseek-ai/dsh-roleplay-character/types'
import { LibraryLauncher } from '../src/client/LibraryLauncher.tsx'
import { LibraryOverlay } from '../src/client/LibraryOverlay.tsx'
import { createLibraryStore } from '../src/client/store.ts'
import { createPinStore, togglePin } from '../src/client/pins.ts'
import type { LibraryLauncherProps, LibraryOverlayProps } from '../src/client/slots.ts'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t = makeTranslate(zh) as LibraryOverlayProps['t']

function storedCard(id: string, name: string, overrides: Partial<CharacterCard> = {}): CharacterCard {
  return {
    id: id as CharacterCard['id'],
    name,
    description: '',
    personality: '',
    scenario: '',
    first_mes: '',
    mes_example: '',
    alternate_greetings: [],
    tags: [],
    creator: '',
    character_version: '1',
    initialScene: [],
    extensions: {},
    createdAt: 0,
    updatedAt: 1_700_000_000_000,
    ...overrides,
  }
}

function storedLorebook(id: string, name: string): Lorebook {
  return {
    id: id as Lorebook['id'],
    name,
    description: '',
    entries: [],
    extensions: {},
  }
}

function mountPage(overrides: Partial<LibraryOverlayProps> = {}) {
  const store = createLibraryStore().create()
  const pins = createPinStore()
  const injected = {
    listCharacters: vi.fn(async () => [storedCard('mira', 'Mira')]),
    putCharacter: vi.fn(async (card: never) => card as unknown as CharacterCard),
    deleteCharacter: vi.fn(async () => {}),
    listLorebooks: vi.fn(async () => [storedLorebook('harbour', 'Harbour')]),
    putLorebook: vi.fn(async (book: never) => book as unknown as Lorebook),
    deleteLorebook: vi.fn(async () => {}),
    newId: () => 'minted',
    importCard: vi.fn(async (_base64: string, _format: 'json' | 'png') => {}),
    exportCard: vi.fn(async (_id: string, _format: 'json' | 'png') => ({
      filename: 'mira.json', mediaType: 'application/json', base64: 'eyJhIjoxfQ==',
    })),
    importLorebook: vi.fn(async (_base64: string, _name: string) => {}),
    exportLorebook: vi.fn(async (_id: string) => ({
      filename: 'harbour.json', mediaType: 'application/json', base64: 'eyJhIjoxfQ==',
    })),
    playCharacter: vi.fn(async (_id: string) => {}),
  }
  const props = {
    t,
    useStore: bindSnapshotSelector(store),
    actions: store.actions,
    ...injected,
    usePins: bindSnapshotSelector(pins),
    togglePin: (id: string) => { pins.set(togglePin(pins.getSnapshot(), id)) },
    ...overrides,
  } as unknown as LibraryOverlayProps
  const view = render(<LibraryOverlay {...props} />)
  return { view, store, injected, pins, props }
}

describe('LibraryLauncher', () => {
  it('opens the page and nothing else', () => {
    const store = createLibraryStore().create()
    const props = {
      wide: true,
      useStore: bindSnapshotSelector(store),
      actions: store.actions,
      t,
    } as unknown as LibraryLauncherProps
    render(<LibraryLauncher {...props} />)
    fireEvent.click(screen.getByLabelText(zh['entry.open']))
    expect(store.getSnapshot().open).toBe(true)
  })

  it('keeps its accessible name when the sidebar is a narrow rail', () => {
    const store = createLibraryStore().create()
    const props = {
      wide: false,
      useStore: bindSnapshotSelector(store),
      actions: store.actions,
      t,
    } as unknown as LibraryLauncherProps
    render(<LibraryLauncher {...props} />)
    expect(screen.getByLabelText(zh['entry.open'])).toBeTruthy()
  })
})

describe('LibraryOverlay', () => {
  it('renders nothing while closed, so the overlay layer stays click-through', () => {
    const { view } = mountPage()
    expect(view.container.firstChild).toBeNull()
  })

  it('reads both tables when it opens', async () => {
    const { store, injected } = mountPage()
    store.actions.open()
    await waitFor(() => { expect(injected.listCharacters).toHaveBeenCalled() })
    expect(injected.listLorebooks).toHaveBeenCalled()
    await screen.findByText('Mira')
  })

  it('shows the other table when the tab changes', async () => {
    const { store } = mountPage()
    store.actions.open()
    await screen.findByText('Mira')
    fireEvent.click(screen.getByText(zh['tab.lorebooks']))
    await screen.findByText('Harbour')
  })

  it('says so when a table is empty rather than showing a bare pane', async () => {
    const { store } = mountPage({
      listCharacters: vi.fn(async () => []),
    })
    store.actions.open()
    await screen.findByText(zh['list.empty.characters'])
  })

  it('opens an editor on the row a person picked', async () => {
    const { store } = mountPage()
    store.actions.open()
    fireEvent.click(await screen.findByText('Mira'))
    await waitFor(() => { expect(store.getSnapshot().characterDraft?.id).toBe('mira') })
  })

  it('starts a new card from the create action', async () => {
    const { store } = mountPage()
    store.actions.open()
    await screen.findByText('Mira')
    fireEvent.click(screen.getByText(zh['action.create']))
    expect(store.getSnapshot().characterDraft?.id).toBe('minted')
    expect(store.getSnapshot().characterDraft?.name).toBe(zh['character.new'])
  })

  it('writes a duplicate under a fresh id and re-reads the list', async () => {
    const { store, injected } = mountPage()
    store.actions.open()
    await screen.findByText('Mira')
    fireEvent.click(screen.getByText(zh['action.duplicate']))
    await waitFor(() => { expect(injected.putCharacter).toHaveBeenCalled() })
    const written = injected.putCharacter.mock.calls[0]?.[0] as unknown as CharacterCard
    expect(written.id).toBe('minted')
    expect(written.name).toBe('Mira (2)')
    await waitFor(() => { expect(injected.listCharacters).toHaveBeenCalledTimes(2) })
  })

  it('does not delete until the confirmation is acknowledged and confirmed', async () => {
    const { store, injected } = mountPage()
    store.actions.open()
    await screen.findByText('Mira')
    fireEvent.click(screen.getByText(zh['action.delete']))
    expect(injected.deleteCharacter).not.toHaveBeenCalled()
    await screen.findByText(zh['delete.character.title'])

    // The confirm control stays unavailable until the risk is acknowledged.
    // Scoped to the confirmation, whose action shares its label with the row's.
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText(zh['delete.confirm']).hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByLabelText(zh['delete.acknowledge']))
    fireEvent.click(dialog.getByText(zh['delete.confirm']))
    await waitFor(() => { expect(injected.deleteCharacter).toHaveBeenCalledWith('mira') })
  })

  it('abandons a deletion on cancel', async () => {
    const { store, injected } = mountPage()
    store.actions.open()
    await screen.findByText('Mira')
    fireEvent.click(screen.getByText(zh['action.delete']))
    fireEvent.click(within(screen.getByRole('dialog')).getByText(zh['action.cancel']))
    expect(store.getSnapshot().pendingDelete).toBeNull()
    expect(injected.deleteCharacter).not.toHaveBeenCalled()
  })

  it('names what a failed read said instead of showing an empty library', async () => {
    const { store } = mountPage({
      listCharacters: vi.fn(async () => { throw new Error('backend down') }),
    })
    store.actions.open()
    await screen.findByText(zh['error.load'].replace('{message}', 'backend down'))
  })

  it('names what a failed save said and keeps the page usable', async () => {
    const { store } = mountPage({
      putCharacter: vi.fn(async () => { throw new Error('rejected') }),
    })
    store.actions.open()
    await screen.findByText('Mira')
    fireEvent.click(screen.getByText(zh['action.duplicate']))
    await screen.findByText(zh['error.save'].replace('{message}', 'rejected'))
  })

  it('closes on the page control', async () => {
    const { store } = mountPage()
    store.actions.open()
    await screen.findByText('Mira')
    fireEvent.click(screen.getByLabelText(zh['page.close']))
    expect(store.getSnapshot().open).toBe(false)
  })
})

describe('library import and export', () => {
  /** The hidden picker the Import button clicks; a file dialog cannot be driven. */
  function picker(): HTMLInputElement {
    return screen.getAllByLabelText(zh['action.import'])
      .find((node): node is HTMLInputElement => node instanceof HTMLInputElement)!
  }

  function pick(file: File): void {
    const input = picker()
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    fireEvent.change(input)
  }

  it('sends a picked .json card as JSON and a picked .png card as PNG', async () => {
    const bench = mountPage()
    bench.store.actions.open()
    await waitFor(() => { expect(screen.getByText('Mira')).toBeDefined() })

    pick(new File([JSON.stringify({ spec: 'chara_card_v2' })], 'mira.json', { type: 'application/json' }))
    await waitFor(() => { expect(bench.injected.importCard).toHaveBeenCalledOnce() })
    expect(bench.injected.importCard.mock.calls[0]?.[1]).toBe('json')

    pick(new File([new Uint8Array([1, 2, 3])], 'MIRA.PNG', { type: 'image/png' }))
    await waitFor(() => { expect(bench.injected.importCard).toHaveBeenCalledTimes(2) })
    expect(bench.injected.importCard.mock.calls[1]?.[1]).toBe('png')
  })

  it('names an imported lorebook after the file, because the format carries none', async () => {
    const bench = mountPage()
    bench.store.actions.open()
    bench.store.actions.setTab('lorebooks')
    await waitFor(() => { expect(screen.getByText('Harbour')).toBeDefined() })

    pick(new File(['{}'], 'Kelmarrow docks.json', { type: 'application/json' }))
    await waitFor(() => { expect(bench.injected.importLorebook).toHaveBeenCalledOnce() })
    expect(bench.injected.importLorebook.mock.calls[0]?.[1]).toBe('Kelmarrow docks')
  })

  it('re-reads the library after an import, so the new record appears', async () => {
    const bench = mountPage()
    bench.store.actions.open()
    await waitFor(() => { expect(bench.injected.listCharacters).toHaveBeenCalledOnce() })
    pick(new File(['{}'], 'mira.json', { type: 'application/json' }))
    await waitFor(() => { expect(bench.injected.listCharacters).toHaveBeenCalledTimes(2) })
  })

  it('says what the Host said when an import is refused, and imports nothing', async () => {
    const bench = mountPage({
      importCard: vi.fn(async () => { throw new Error('unsupported character card') }),
    })
    bench.store.actions.open()
    await waitFor(() => { expect(screen.getByText('Mira')).toBeDefined() })
    pick(new File(['{}'], 'mira.json', { type: 'application/json' }))
    await waitFor(() => { expect(screen.getByText(/unsupported character card/)).toBeDefined() })
  })

  it('offers PNG export only for a card that has an avatar to carry it', async () => {
    const bench = mountPage({
      listCharacters: vi.fn(async () => [
        storedCard('mira', 'Mira', { avatar: 'data:image/png;base64,AAAA' }),
        storedCard('teo', 'Teo'),
      ]),
    })
    bench.store.actions.open()
    await waitFor(() => { expect(screen.getByText('Teo')).toBeDefined() })
    const rows = screen.getAllByRole('listitem')
    expect(within(rows[0]!).queryByText(zh['action.exportPng'])).not.toBeNull()
    expect(within(rows[1]!).queryByText(zh['action.exportPng'])).toBeNull()
  })

  it('asks the Host for the file the row names, in the format the button chose', async () => {
    const bench = mountPage()
    bench.store.actions.open()
    await waitFor(() => { expect(screen.getByText('Mira')).toBeDefined() })
    fireEvent.click(screen.getByText(zh['action.exportJson']))
    await waitFor(() => { expect(bench.injected.exportCard).toHaveBeenCalledWith('mira', 'json') })
  })

  it('exports a lorebook through the lorebook verb, which takes no format', async () => {
    const bench = mountPage()
    bench.store.actions.open()
    bench.store.actions.setTab('lorebooks')
    await waitFor(() => { expect(screen.getByText('Harbour')).toBeDefined() })
    fireEvent.click(screen.getByText(zh['action.exportJson']))
    await waitFor(() => { expect(bench.injected.exportLorebook).toHaveBeenCalledWith('harbour') })
  })
})

describe('playing a card from the library', () => {
  it('starts the session and closes the page, so the click lands in the conversation', async () => {
    const b = mountPage()
    b.store.actions.open()
    await screen.findByText('Mira')
    fireEvent.click(screen.getByText(zh['action.play']))
    await waitFor(() => { expect(b.injected.playCharacter).toHaveBeenCalledWith('mira') })
    await waitFor(() => { expect(b.store.getSnapshot().open).toBe(false) })
  })

  it('keeps the page open and names the failure when the session cannot be started', async () => {
    const b = mountPage()
    b.injected.playCharacter.mockImplementationOnce(async () => { throw new Error('no workspace') })
    b.store.actions.open()
    await screen.findByText('Mira')
    fireEvent.click(screen.getByText(zh['action.play']))
    await screen.findByText(/no workspace/)
    expect(b.store.getSnapshot().open).toBe(true)
  })

  it('offers no play action on the lorebook tab, where a record is not played on its own', async () => {
    const b = mountPage()
    b.store.actions.open()
    b.store.actions.setTab('lorebooks')
    await screen.findByText('Harbour')
    expect(screen.queryByText(zh['action.play'])).toBeNull()
  })
})
