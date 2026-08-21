// @vitest-environment jsdom
// The sidebar's pinned-character section: what it draws in each column state,
// what it does with a pin whose card is gone, and that clicking a row asks the
// host to play that card.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { PinnedSection, resolvePinned } from '../src/client/PinnedSection.tsx'
import { createPinStore } from '../src/client/pins.ts'
import { zh } from '../src/client/locales.ts'
import type { PinnedCard, PinnedSectionProps } from '../src/client/slots.ts'

afterEach(cleanup)

const t = makeTranslate(zh) as PinnedSectionProps['t']

const CARDS: PinnedCard[] = [
  { id: 'mira', name: 'Mira', avatar: 'data:image/png;base64,AA' },
  { id: 'juno', name: 'Juno' },
  // An imported card can carry an empty avatar string rather than no field.
  { id: 'ada', name: 'Ada', avatar: '' },
  // The library does not require a name, so the portrait needs a fallback.
  { id: 'nameless', name: '' },
]

function mount({ pinned = ['mira'], wide = true, cards = CARDS }: {
  pinned?: string[]
  wide?: boolean
  cards?: PinnedCard[] | (() => Promise<PinnedCard[]>)
} = {}) {
  const pins = createPinStore()
  pins.set(pinned)
  const listCharacters = vi.fn(typeof cards === 'function' ? cards : async () => cards)
  const playCharacter = vi.fn(async () => {})
  const expandSidebar = vi.fn()
  const props = {
    wide,
    t,
    usePins: bindSnapshotSelector(pins),
    listCharacters,
    playCharacter,
    expandSidebar,
  } as unknown as PinnedSectionProps
  const view = render(<PinnedSection {...props} />)
  return { view, pins, listCharacters, playCharacter, expandSidebar }
}

describe('resolvePinned', () => {
  it('keeps pin order rather than library order', () => {
    expect(resolvePinned(CARDS, ['juno', 'mira']).map(card => card.id)).toEqual(['juno', 'mira'])
  })

  it('drops a pin whose card is gone rather than drawing an unclickable ghost', () => {
    // The pin set is a browser preference; it cannot observe a deletion made
    // in another window, so a stale id has to fall out here.
    expect(resolvePinned(CARDS, ['mira', 'deleted'])).toEqual([CARDS[0]])
  })
})

describe('PinnedSection', () => {
  it('renders nothing at all when nothing is pinned, and never asks the Host', () => {
    const b = mount({ pinned: [] })
    expect(b.view.container.firstChild).toBeNull()
    expect(b.listCharacters).not.toHaveBeenCalled()
  })

  it('lists the pinned cards under a heading when the column is wide', async () => {
    mount({ pinned: ['juno', 'mira'] })
    await screen.findByText(zh['pinned.heading'])
    const names = screen.getAllByRole('button').map(button => button.textContent)
    expect(names).toEqual(['JJuno', 'Mira'])
  })

  it('plays the clicked card without touching the column', async () => {
    const b = mount()
    const row = await screen.findByRole('button', { name: 'Mira' })
    fireEvent.click(row)
    expect(b.playCharacter).toHaveBeenCalledWith('mira')
    expect(b.expandSidebar).not.toHaveBeenCalled()
  })

  it('folds to avatar-only buttons on the rail and expands the column on use', async () => {
    const b = mount({ wide: false })
    const row = await screen.findByRole('button', { name: 'Mira' })
    // The rail row carries no visible text: the name rides the label and the
    // tooltip, exactly as the other rail controls do.
    expect(row.textContent).toBe('')
    fireEvent.click(row)
    // A rail click both applies the card and opens the column, so the person
    // lands somewhere they can see what changed.
    expect(b.expandSidebar).toHaveBeenCalledOnce()
    expect(b.playCharacter).toHaveBeenCalledWith('mira')
  })

  it('renders an initial for a card with no portrait, and for one whose portrait is blank', async () => {
    mount({ pinned: ['juno', 'ada'] })
    const juno = await screen.findByRole('button', { name: /Juno/u })
    expect(juno.querySelector('img')).toBeNull()
    expect(juno.textContent).toBe('JJuno')
    const ada = screen.getByRole('button', { name: /Ada/u })
    expect(ada.querySelector('img')).toBeNull()
    expect(ada.textContent).toBe('AAda')
  })

  it('falls back to a placeholder glyph for a card with no name to take an initial from', async () => {
    mount({ pinned: ['nameless'] })
    // The glyph is aria-hidden, so it is found by text rather than by name —
    // a nameless card has no accessible name to offer either way.
    expect(await screen.findByText('?')).toBeTruthy()
  })

  it('stays empty when the listing fails, because the sidebar has no notice surface', async () => {
    const b = mount({ cards: () => Promise.reject(new Error('offline')) })
    await waitFor(() => { expect(b.listCharacters).toHaveBeenCalled() })
    expect(b.view.container.firstChild).toBeNull()
  })
})

it('drops a failed start rather than surfacing an error the sidebar cannot show', async () => {
  const b = mount({ pinned: ['mira'] })
  b.playCharacter.mockImplementationOnce(async () => { throw new Error('no workspace') })
  await screen.findByText('Mira')
  fireEvent.click(screen.getByText('Mira'))
  await waitFor(() => { expect(b.playCharacter).toHaveBeenCalledWith('mira') })
  expect(screen.getByText('Mira')).toBeTruthy()
})
