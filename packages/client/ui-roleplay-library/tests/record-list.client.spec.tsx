// @vitest-environment jsdom
/**
 * The record rows. Both tabs render through this list, so what is asserted is
 * that a row addresses its own record: the callbacks carry the row's id, and
 * a row without an avatar renders no image rather than a broken one.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { RecordList, type RecordRow } from '../src/client/RecordList.tsx'
import type { Translate } from '../src/client/slots.ts'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t = makeTranslate(zh) as Translate

const row = (id: string, title: string, overrides: Partial<RecordRow> = {}): RecordRow => ({
  id, title, subtitle: 'updated', ...overrides,
})

function mount(rows: readonly RecordRow[], pins?: { pinned: readonly string[] }) {
  const callbacks = { onEdit: vi.fn(), onDuplicate: vi.fn(), onDelete: vi.fn(), onExport: vi.fn() }
  const onTogglePin = vi.fn()
  render(
    <RecordList
      rows={rows} emptyText="empty" t={t} {...callbacks}
      {...(pins === undefined ? {} : { pinned: pins.pinned, onTogglePin })}
    />,
  )
  return { ...callbacks, onTogglePin }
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

  it('addresses the picked row by its own id', () => {
    const callbacks = mount([row('mira', 'Mira'), row('aldo', 'Aldo')])
    fireEvent.click(screen.getByText('Aldo'))
    expect(callbacks.onEdit).toHaveBeenCalledWith('aldo')
    fireEvent.click(screen.getAllByText(zh['action.duplicate'])[1] as HTMLButtonElement)
    expect(callbacks.onDuplicate).toHaveBeenCalledWith('aldo')
    fireEvent.click(screen.getAllByText(zh['action.delete'])[0] as HTMLButtonElement)
    expect(callbacks.onDelete).toHaveBeenCalledWith('mira')
  })

  it('renders an avatar only when the row carries one', () => {
    mount([row('mira', 'Mira', { avatar: 'data:image/png;base64,AA' }), row('aldo', 'Aldo')])
    const images = screen.getAllByRole('presentation', { hidden: true })
      .filter(node => node.tagName === 'IMG')
    expect(images).toHaveLength(1)
  })

  it('treats an empty avatar string as no avatar', () => {
    mount([row('mira', 'Mira', { avatar: '' })])
    expect(document.querySelector('img')).toBeNull()
  })
})

describe('RecordList pinning', () => {
  it('offers no pin action for a table with no sidebar surface', () => {
    mount([row('harbour', 'Harbour')])
    expect(screen.queryByRole('button', { name: zh['action.pin'] })).toBeNull()
    expect(screen.queryByRole('button', { name: zh['action.unpin'] })).toBeNull()
  })

  it('offers the PNG export only for a row carrying a portrait to write it into', () => {
    const b = mount([row('mira', 'Mira', { avatar: 'data:image/png;base64,AA' })])
    fireEvent.click(screen.getByRole('button', { name: zh['action.exportPng'] }))
    expect(b.onExport).toHaveBeenCalledWith('mira', 'png')
  })

  it('offers pin or unpin per row, following that row own pin state', () => {
    const b = mount([row('mira', 'Mira'), row('juno', 'Juno')], { pinned: ['juno'] })
    fireEvent.click(screen.getByRole('button', { name: zh['action.pin'] }))
    expect(b.onTogglePin).toHaveBeenCalledWith('mira')
    fireEvent.click(screen.getByRole('button', { name: zh['action.unpin'] }))
    expect(b.onTogglePin).toHaveBeenCalledWith('juno')
  })
})
