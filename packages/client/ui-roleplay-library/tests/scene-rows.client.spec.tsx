// @vitest-environment jsdom
/**
 * The opening-scene row list. The behaviour that matters is that `type` stays
 * free text — a card must be able to name a kind the suggestions do not — and
 * that reordering and removal report whole lists rather than mutating.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { SceneEntry } from '@deepseek-ai/dsh-roleplay-scene/types'
import { SceneRows, moveRow } from '../src/client/SceneRows.tsx'
import type { Translate } from '../src/client/slots.ts'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t = makeTranslate(zh) as Translate

const entry = (id: string, type: string, name: string): SceneEntry => ({
  id: id as SceneEntry['id'],
  type,
  name,
  description: '',
})

function mount(entries: readonly SceneEntry[], onChange = vi.fn()) {
  let seq = 0
  render(
    <SceneRows entries={entries} t={t} newId={() => `minted-${++seq}`} onChange={onChange} />,
  )
  return onChange
}

describe('moveRow', () => {
  it('moves one row to the target index', () => {
    expect(moveRow(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
  })

  it('returns an unchanged copy when the destination is out of range', () => {
    expect(moveRow(['a', 'b'], 0, -1)).toEqual(['a', 'b'])
    expect(moveRow(['a', 'b'], 1, 2)).toEqual(['a', 'b'])
  })

  it('returns an unchanged copy when a row is moved onto itself', () => {
    expect(moveRow(['a', 'b'], 1, 1)).toEqual(['a', 'b'])
  })
})

describe('SceneRows', () => {
  it('explains what an empty opening scene means instead of showing a bare list', () => {
    mount([])
    expect(screen.getByText(zh['scene.empty'])).toBeTruthy()
  })

  it('adds a row with a minted id', () => {
    const onChange = mount([])
    fireEvent.click(screen.getByText(zh['action.addRow']))
    expect(onChange).toHaveBeenCalledWith([
      { id: 'minted-1', type: 'character', name: '', description: '' },
    ])
  })

  it('accepts a type outside the suggested set, because the tools do', () => {
    const onChange = mount([entry('a', 'character', 'Mira')])
    fireEvent.change(screen.getAllByLabelText(zh['scene.field.type'])[0] as HTMLInputElement, {
      target: { value: 'weather' },
    })
    expect(onChange).toHaveBeenCalledWith([
      { id: 'a', type: 'weather', name: 'Mira', description: '' },
    ])
  })

  it('edits one row without touching its neighbours', () => {
    const onChange = mount([entry('a', 'character', 'Mira'), entry('b', 'location', 'Harbour')])
    fireEvent.change(screen.getAllByLabelText(zh['scene.field.name'])[1] as HTMLInputElement, {
      target: { value: 'Dock' },
    })
    expect(onChange).toHaveBeenCalledWith([
      { id: 'a', type: 'character', name: 'Mira', description: '' },
      { id: 'b', type: 'location', name: 'Dock', description: '' },
    ])
  })

  it('reorders rows and cannot move the ends past the list', () => {
    const rows = [entry('a', 'character', 'Mira'), entry('b', 'location', 'Harbour')]
    const onChange = mount(rows)
    const up = screen.getAllByLabelText(zh['action.moveUp'])
    const down = screen.getAllByLabelText(zh['action.moveDown'])
    expect((up[0] as HTMLButtonElement).disabled).toBe(true)
    expect((down[1] as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(down[0] as HTMLButtonElement)
    expect(onChange).toHaveBeenCalledWith([rows[1], rows[0]])
  })

  it('removes exactly the row whose control was used', () => {
    const rows = [entry('a', 'character', 'Mira'), entry('b', 'location', 'Harbour')]
    const onChange = mount(rows)
    fireEvent.click(screen.getAllByLabelText(zh['action.removeRow'])[0] as HTMLButtonElement)
    expect(onChange).toHaveBeenCalledWith([rows[1]])
  })
})
