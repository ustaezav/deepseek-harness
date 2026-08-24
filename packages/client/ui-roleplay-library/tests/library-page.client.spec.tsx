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

/**
 * Open one record's overflow list. Every verb but Play lives behind it now, so
 * a test reaches them the way a person does.
 */
function openMore(name: string): void {
  fireEvent.click(screen.getByRole('button', {
    name: zh['action.more'].replace('{name}', name),
  }))
}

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
    beginPlay: vi.fn(async (_id: string) => true),
    composeOpening: vi.fn(async (_instruction?: string) => ({
      characterId: 'mira' as CharacterCard['id'],
      greeting: 'A week is a long time.',
      scene: [],
      origin: { kind: 'composed' as const, provider: 'deepseek', model: 'deepseek-chat' },
    })),
    commitPlay: vi.fn(async (_opening?: unknown) => {}),
    cancelPlay: vi.fn(() => {}),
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
    openMore('Mira')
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
    openMore('Mira')
    fireEvent.click(screen.getByText(zh['action.delete']))
    expect(injected.deleteCharacter).not.toHaveBeenCalled()
    await screen.findByText(zh['delete.character.title'])

    // The confirm control stays unavailable until the risk is acknowledged.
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
    openMore('Mira')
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
    openMore('Mira')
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

/** A stand-in for the transfer object a drop or paste event carries. */
function transfer(files: File[], text = ''): DataTransfer {
  return {
    files: { item: (index: number) => files[index] ?? null, length: files.length },
    items: { length: files.length },
    getData: () => text,
  } as unknown as DataTransfer
}

describe('library browsing', () => {
  const twoCards = {
    listCharacters: vi.fn(async () => [storedCard('mira', 'Mira'), storedCard('kael', 'Kael')]),
  }

  it('narrows the gallery to the cards whose name matches', async () => {
    const { store } = mountPage(twoCards)
    store.actions.open()
    await screen.findByText('Kael')
    fireEvent.change(screen.getByLabelText(zh['search.label']), { target: { value: 'mir' } })
    expect(screen.queryByText('Kael')).toBeNull()
    expect(screen.getByText('Mira')).toBeTruthy()
  })

  it('ignores case, because a person types the name they remember', async () => {
    const { store } = mountPage(twoCards)
    store.actions.open()
    await screen.findByText('Kael')
    fireEvent.change(screen.getByLabelText(zh['search.label']), { target: { value: 'KAEL' } })
    expect(screen.getByText('Kael')).toBeTruthy()
  })

  it('names the query that matched nothing, not the empty-library sentence', async () => {
    const { store } = mountPage(twoCards)
    store.actions.open()
    await screen.findByText('Mira')
    fireEvent.change(screen.getByLabelText(zh['search.label']), { target: { value: 'zzz' } })
    expect(screen.getByText(zh['list.empty.search'].replace('{query}', 'zzz'))).toBeTruthy()
    expect(screen.queryByText(zh['list.empty.characters'])).toBeNull()
  })

  it('says the right pane is waiting for a pick rather than leaving it blank', async () => {
    const { store } = mountPage()
    store.actions.open()
    await screen.findByText('Mira')
    expect(screen.getByText(zh['editor.empty.characters'])).toBeTruthy()
    fireEvent.click(screen.getByText('Mira'))
    await waitFor(() => { expect(screen.queryByText(zh['editor.empty.characters'])).toBeNull() })
  })

  it('draws the empty pane for the tab a person is actually on', async () => {
    const { store } = mountPage()
    store.actions.open()
    store.actions.setTab('lorebooks')
    await screen.findByText('Harbour')
    expect(screen.getByText(zh['editor.empty.lorebooks'])).toBeTruthy()
  })
})

describe('library drop and paste', () => {
  const card = new File(['{}'], 'mira.json', { type: 'application/json' })

  /** The page surface, which is the drop target. */
  function page(): HTMLElement {
    return screen.getByLabelText(zh['page.title'])
  }

  async function openPage() {
    const bench = mountPage()
    bench.store.actions.open()
    await screen.findByText('Mira')
    return bench
  }

  it('says a drag is landing somewhere, and stops saying it when the drag leaves', async () => {
    await openPage()
    fireEvent.dragEnter(page(), { dataTransfer: transfer([card]) })
    expect(screen.getByText(zh['drop.hint'])).toBeTruthy()
    fireEvent.dragLeave(page(), { dataTransfer: transfer([card]) })
    expect(screen.queryByText(zh['drop.hint'])).toBeNull()
  })

  it('keeps the highlight while the pointer crosses children inside the page', async () => {
    await openPage()
    fireEvent.dragEnter(page(), { dataTransfer: transfer([card]) })
    fireEvent.dragEnter(page(), { dataTransfer: transfer([card]) })
    fireEvent.dragLeave(page(), { dataTransfer: transfer([card]) })
    expect(screen.getByText(zh['drop.hint'])).toBeTruthy()
  })

  it('imports a dropped card file and clears the highlight', async () => {
    const bench = await openPage()
    fireEvent.dragEnter(page(), { dataTransfer: transfer([card]) })
    fireEvent.drop(page(), { dataTransfer: transfer([card]) })
    await waitFor(() => { expect(bench.injected.importCard).toHaveBeenCalledOnce() })
    expect(bench.injected.importCard.mock.calls[0]?.[1]).toBe('json')
    expect(screen.queryByText(zh['drop.hint'])).toBeNull()
  })

  it('imports pasted card JSON as a JSON document', async () => {
    const bench = await openPage()
    fireEvent.paste(document, { clipboardData: transfer([], '{"spec":"chara_card_v2"}') })
    await waitFor(() => { expect(bench.injected.importCard).toHaveBeenCalledOnce() })
    expect(bench.injected.importCard.mock.calls[0]?.[1]).toBe('json')
  })

  it('gives a pasted lorebook the translated stand-in name, having no filename', async () => {
    const bench = await openPage()
    bench.store.actions.setTab('lorebooks')
    await screen.findByText('Harbour')
    fireEvent.paste(document, { clipboardData: transfer([], '{"entries":[]}') })
    await waitFor(() => {
      expect(bench.injected.importLorebook).toHaveBeenCalledWith(expect.any(String), zh['import.pasted'])
    })
  })

  it('ignores a paste of ordinary prose rather than failing an import on it', async () => {
    const bench = await openPage()
    fireEvent.paste(document, { clipboardData: transfer([], 'Mira is still angry') })
    expect(bench.injected.importCard).not.toHaveBeenCalled()
  })

  it('stops listening for a paste once the page is closed', async () => {
    const bench = await openPage()
    bench.store.actions.close()
    // The listener goes with the render that closes the page, so the paste has
    // to come after that render, not merely after the store write.
    await waitFor(() => { expect(screen.queryByText('Mira')).toBeNull() })
    fireEvent.paste(document, { clipboardData: transfer([], '{"spec":"chara_card_v2"}') })
    expect(bench.injected.importCard).not.toHaveBeenCalled()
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
    openMore('Mira')
    expect(screen.queryByText(zh['action.exportPng'])).not.toBeNull()
    openMore('Teo')
    expect(screen.queryByText(zh['action.exportPng'])).toBeNull()
  })

  it('asks the Host for the file the row names, in the format the button chose', async () => {
    const bench = mountPage()
    bench.store.actions.open()
    await waitFor(() => { expect(screen.getByText('Mira')).toBeDefined() })
    openMore('Mira')
    fireEvent.click(screen.getByText(zh['action.exportJson']))
    await waitFor(() => { expect(bench.injected.exportCard).toHaveBeenCalledWith('mira', 'json') })
  })

  it('exports a lorebook through the lorebook verb, which takes no format', async () => {
    const bench = mountPage()
    bench.store.actions.open()
    bench.store.actions.setTab('lorebooks')
    await waitFor(() => { expect(screen.getByText('Harbour')).toBeDefined() })
    openMore('Harbour')
    fireEvent.click(screen.getByText(zh['action.exportJson']))
    await waitFor(() => { expect(bench.injected.exportLorebook).toHaveBeenCalledWith('harbour') })
  })
})

/** Open the page and click Play on the fixture card, which opens the picker. */
async function clickPlay(b: ReturnType<typeof mountPage>): Promise<void> {
  b.store.actions.open()
  await screen.findByText('Mira')
  fireEvent.click(screen.getByText(zh['action.play']))
}

describe('playing a card from the library', () => {
  it('asks which opening to start from before recording anything', async () => {
    const b = mountPage()
    await clickPlay(b)
    await screen.findByRole('dialog')
    // The play is resolved so an opening can be composed against a session,
    // but nothing is recorded until the person starts.
    expect(b.injected.beginPlay).toHaveBeenCalledWith('mira')
    expect(b.injected.commitPlay).not.toHaveBeenCalled()
    expect(b.store.getSnapshot().open).toBe(true)
  })

  it("starts on the card's own opening and closes the page, so the click lands in the conversation", async () => {
    const b = mountPage()
    await clickPlay(b)
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByText(zh['opening.action.play']))
    await waitFor(() => { expect(b.injected.commitPlay).toHaveBeenCalledWith(undefined) })
    await waitFor(() => { expect(b.store.getSnapshot().open).toBe(false) })
  })

  it('records the alternate a person picked, carrying its index', async () => {
    const b = mountPage({
      listCharacters: vi.fn(async () => [storedCard('mira', 'Mira', {
        first_mes: 'You are late.', alternate_greetings: ['The door was open.'],
      })]),
    })
    await clickPlay(b)
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByLabelText(zh['opening.option.alternate'].replace('{index}', '1')))
    fireEvent.click(screen.getByText(zh['opening.action.play']))

    await waitFor(() => {
      expect(b.injected.commitPlay).toHaveBeenCalledWith({
        characterId: 'mira',
        greeting: 'The door was open.',
        scene: [],
        origin: { kind: 'alternate', index: 0 },
      })
    })
  })

  it('composes against the play in progress and records the draft the person accepted', async () => {
    const b = mountPage()
    await clickPlay(b)
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByLabelText(zh['opening.option.compose']))
    fireEvent.change(screen.getByLabelText(zh['opening.instruction.label']), {
      target: { value: 'a week later' },
    })
    fireEvent.click(screen.getByText(zh['opening.action.compose']))
    await waitFor(() => { expect(b.injected.composeOpening).toHaveBeenCalledWith('a week later') })

    fireEvent.click(screen.getByText(zh['opening.action.play']))
    await waitFor(() => {
      expect(b.injected.commitPlay).toHaveBeenCalledWith(expect.objectContaining({
        greeting: 'A week is a long time.',
        origin: { kind: 'composed', provider: 'deepseek', model: 'deepseek-chat' },
      }))
    })
  })

  it('abandons the play when the picker is cancelled, recording nothing', async () => {
    const b = mountPage()
    await clickPlay(b)
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByText(zh['opening.action.cancel']))
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull() })
    expect(b.injected.cancelPlay).toHaveBeenCalled()
    expect(b.injected.commitPlay).not.toHaveBeenCalled()
    expect(b.store.getSnapshot().open).toBe(true)
  })

  it('names a failed compose and keeps the picker open', async () => {
    const b = mountPage()
    b.injected.composeOpening.mockImplementationOnce(async () => {
      throw new Error('no provider/model available')
    })
    await clickPlay(b)
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByLabelText(zh['opening.option.compose']))
    fireEvent.click(screen.getByText(zh['opening.action.compose']))
    await screen.findByText(/no provider\/model available/)
    expect(screen.queryByRole('dialog')).not.toBeNull()
  })

  it('keeps the page open and names the failure when the session cannot be started', async () => {
    const b = mountPage()
    b.injected.commitPlay.mockImplementationOnce(async () => { throw new Error('no workspace') })
    await clickPlay(b)
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByText(zh['opening.action.play']))
    await screen.findByText(/no workspace/)
    expect(b.store.getSnapshot().open).toBe(true)
  })

  it('plays nothing when there is no session to play in', async () => {
    const b = mountPage()
    b.injected.beginPlay.mockImplementationOnce(async () => false)
    await clickPlay(b)
    await waitFor(() => { expect(b.injected.beginPlay).toHaveBeenCalled() })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(b.injected.commitPlay).not.toHaveBeenCalled()
  })

  it('offers no play action on the lorebook tab, where a record is not played on its own', async () => {
    const b = mountPage()
    b.store.actions.open()
    b.store.actions.setTab('lorebooks')
    await screen.findByText('Harbour')
    expect(screen.queryByText(zh['action.play'])).toBeNull()
  })
})
