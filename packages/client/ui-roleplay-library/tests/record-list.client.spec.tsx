// @vitest-environment jsdom
/**
 * The lorebook rows. What is asserted is that a row addresses its own record:
 * the callbacks carry the row's id, the overflow offers only the verbs this
 * table has, and the row the editor holds is the one drawn as selected.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { RecordList } from '../src/client/RecordList.tsx'
import type { RecordActions, RecordRow } from '../src/client/records.ts'
import type { Translate } from '../src/client/slots.ts'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t = makeTranslate(zh) as Translate

const row = (id: string, title: string, overrides: Partial<RecordRow> = {}): RecordRow => ({
  id, title, subtitle: 'updated', ...overrides,
})

function mount(rows: readonly RecordRow[], extra: Partial<RecordActions> = {}, selectedId: string | null = null) {
  const verbs = {
    onEdit: vi.fn(), onDuplicate: vi.fn(), onDelete: vi.fn(), onExport: vi.fn(), ...extra,
  }
  render(
    <RecordList rows={rows} emptyText="empty" selectedId={selectedId} t={t} verbs={verbs} />,
  )
  return verbs
}

/** Open one row's overflow list, addressed the way a person addresses it. */
function openMore(name: string): void {
  fireEvent.click(screen.getByRole('button', {
    name: zh['action.more'].replace('{name}', name),
  }))
}

describe('RecordList', () => {
  it('shows the caller empty-state sentence instead of an empty list', () => {
    mount([])
    expect(screen.getByText('empty')).toBeTruthy()
    expect(screen.queryByRole('listitem')).toBeNull()
  })

  it('shows each row title and subtitle', () => {
    mount([row('mira', 'Mira'), row('aldo', 'Aldo', { subtitle: '2 entries' })])
    expect(screen.getByText('Mira')).toBeTruthy()
    expect(screen.getByText('2 entries')).toBeTruthy()
  })

  it('opens the record the person clicked, not another row', () => {
    const verbs = mount([row('mira', 'Mira'), row('aldo', 'Aldo')])
    fireEvent.click(screen.getByText('Aldo'))
    expect(verbs.onEdit).toHaveBeenCalledWith('aldo')
  })

  it('addresses the overflow verbs to the row that opened the list', () => {
    const verbs = mount([row('mira', 'Mira'), row('aldo', 'Aldo')])
    openMore('Aldo')
    fireEvent.click(screen.getByText(zh['action.duplicate']))
    expect(verbs.onDuplicate).toHaveBeenCalledWith('aldo')
    openMore('Mira')
    fireEvent.click(screen.getByText(zh['action.delete']))
    expect(verbs.onDelete).toHaveBeenCalledWith('mira')
  })

  it('keeps one row list open at a time, so a verb is never ambiguous', () => {
    mount([row('mira', 'Mira'), row('aldo', 'Aldo')])
    openMore('Mira')
    openMore('Aldo')
    expect(screen.getAllByText(zh['action.duplicate'])).toHaveLength(1)
  })

  it('offers no play control for a table whose records are not played', () => {
    mount([row('harbour', 'Harbour')])
    expect(screen.queryByText(zh['action.play'])).toBeNull()
  })

  it('offers no pin verb for a table with no sidebar surface', () => {
    mount([row('harbour', 'Harbour')])
    openMore('Harbour')
    expect(screen.queryByText(zh['action.pin'])).toBeNull()
    expect(screen.queryByText(zh['action.unpin'])).toBeNull()
  })

  it('offers the PNG export only for a row carrying a portrait to write it into', () => {
    const verbs = mount([
      row('mira', 'Mira', { avatar: 'data:image/png;base64,AA' }),
      row('aldo', 'Aldo'),
    ])
    openMore('Aldo')
    expect(screen.queryByText(zh['action.exportPng'])).toBeNull()
    openMore('Mira')
    fireEvent.click(screen.getByText(zh['action.exportPng']))
    expect(verbs.onExport).toHaveBeenCalledWith('mira', 'png')
  })

  it('offers pin or unpin per row, following that row own pin state', () => {
    const onTogglePin = vi.fn()
    mount([row('mira', 'Mira'), row('juno', 'Juno')], { pinned: ['juno'], onTogglePin })
    openMore('Mira')
    fireEvent.click(screen.getByText(zh['action.pin']))
    expect(onTogglePin).toHaveBeenCalledWith('mira')
    openMore('Juno')
    fireEvent.click(screen.getByText(zh['action.unpin']))
    expect(onTogglePin).toHaveBeenCalledWith('juno')
  })

  it('draws the row the editor is holding as the selected one', () => {
    const { container } = render(
      <RecordList
        rows={[row('mira', 'Mira'), row('aldo', 'Aldo')]}
        emptyText="empty"
        selectedId="aldo"
        t={t}
        verbs={{ onEdit: vi.fn(), onDuplicate: vi.fn(), onDelete: vi.fn(), onExport: vi.fn() }}
      />,
    )
    const rows = [...container.querySelectorAll('li')]
    expect(rows[0]!.className).not.toEqual(rows[1]!.className)
  })
})
