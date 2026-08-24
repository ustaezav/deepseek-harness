// @vitest-environment jsdom
/**
 * The character gallery. A tile is a card's portrait, so what is asserted is
 * that the portrait is what opens the card, that a card without one still
 * shows something addressable rather than a broken image, and that Play stays
 * a permanent control while the rest of the verbs live in the overflow.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { CardGrid } from '../src/client/CardGrid.tsx'
import type { RecordActions, RecordRow } from '../src/client/records.ts'
import type { Translate } from '../src/client/slots.ts'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t = makeTranslate(zh) as Translate
const PORTRAIT = 'data:image/png;base64,AA'

const row = (id: string, title: string, overrides: Partial<RecordRow> = {}): RecordRow => ({
  id, title, subtitle: 'updated', ...overrides,
})

function mount(rows: readonly RecordRow[], extra: Partial<RecordActions> = {}, selectedId: string | null = null) {
  const verbs = {
    onEdit: vi.fn(), onDuplicate: vi.fn(), onDelete: vi.fn(), onExport: vi.fn(),
    onPlay: vi.fn(), pinned: [] as readonly string[], onTogglePin: vi.fn(), ...extra,
  }
  render(<CardGrid rows={rows} emptyText="empty" selectedId={selectedId} t={t} verbs={verbs} />)
  return verbs
}

/** Open one tile's overflow list, addressed the way a person addresses it. */
function openMore(name: string): void {
  fireEvent.click(screen.getByRole('button', {
    name: zh['action.more'].replace('{name}', name),
  }))
}

describe('CardGrid', () => {
  it('shows the empty-state sentence instead of an empty grid', () => {
    mount([])
    expect(screen.getByText('empty')).toBeTruthy()
    expect(screen.queryByRole('listitem')).toBeNull()
  })

  it('opens the card whose portrait was clicked', () => {
    const verbs = mount([row('mira', 'Mira'), row('kael', 'Kael')])
    fireEvent.click(screen.getByRole('button', {
      name: zh['action.edit.record'].replace('{name}', 'Kael'),
    }))
    expect(verbs.onEdit).toHaveBeenCalledWith('kael')
  })

  it('renders the portrait a card carries', () => {
    mount([row('mira', 'Mira', { avatar: PORTRAIT })])
    expect(document.querySelector('img')?.getAttribute('src')).toBe(PORTRAIT)
  })

  it('stands a card with no portrait on its initial rather than a broken image', () => {
    mount([row('mira', 'Mira')])
    expect(document.querySelector('img')).toBeNull()
    expect(screen.getByText('M')).toBeTruthy()
  })

  it('treats an empty portrait string as no portrait', () => {
    mount([row('mira', 'Mira', { avatar: '' })])
    expect(document.querySelector('img')).toBeNull()
  })

  it('keeps Play a permanent control and addresses it to its own card', () => {
    const verbs = mount([row('mira', 'Mira'), row('kael', 'Kael')])
    const plays = screen.getAllByText(zh['action.play'])
    expect(plays).toHaveLength(2)
    fireEvent.click(plays[1]!)
    expect(verbs.onPlay).toHaveBeenCalledWith('kael')
  })

  it('addresses the overflow verbs to the tile that opened the list', () => {
    const verbs = mount([row('mira', 'Mira'), row('kael', 'Kael')])
    openMore('Kael')
    fireEvent.click(screen.getByText(zh['action.duplicate']))
    expect(verbs.onDuplicate).toHaveBeenCalledWith('kael')
    openMore('Mira')
    fireEvent.click(screen.getByText(zh['action.delete']))
    expect(verbs.onDelete).toHaveBeenCalledWith('mira')
  })

  it('marks the pinned card, and follows that card own pin state in the overflow', () => {
    const verbs = mount([row('mira', 'Mira'), row('juno', 'Juno')], { pinned: ['juno'] })
    expect(screen.getByLabelText(zh['state.pinned'])).toBeTruthy()
    openMore('Juno')
    fireEvent.click(screen.getByText(zh['action.unpin']))
    expect(verbs.onTogglePin).toHaveBeenCalledWith('juno')
  })

  it('draws the card the editor is holding as the selected one', () => {
    const { container } = render(
      <CardGrid
        rows={[row('mira', 'Mira'), row('kael', 'Kael')]}
        emptyText="empty"
        selectedId="kael"
        t={t}
        verbs={{ onEdit: vi.fn(), onDuplicate: vi.fn(), onDelete: vi.fn(), onExport: vi.fn() }}
      />,
    )
    const tiles = [...container.querySelectorAll('li')]
    expect(tiles[0]!.className).not.toEqual(tiles[1]!.className)
  })
})
