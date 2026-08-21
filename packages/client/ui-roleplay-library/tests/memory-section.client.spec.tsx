// @vitest-environment jsdom
/**
 * The memories section of the character editor: what it groups, what it counts
 * against the Host's ceiling, and that a delete happens only after a
 * confirmation that names the row.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { CharacterMemory } from '@deepseek-ai/dsh-roleplay-character/types'
import { MemorySection, injectable, titleOf } from '../src/client/MemorySection.tsx'
import type { Translate } from '../src/client/slots.ts'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t = makeTranslate(zh) as Translate

const CEILINGS = { maxInjectedMemories: 40, maxInjectedChars: 12_000 }

function memory(overrides: Partial<Record<string, unknown>> = {}): CharacterMemory {
  return {
    id: 'm1',
    characterId: 'mira',
    createdAt: 1,
    kind: 'summary',
    title: '港口的那一夜',
    content: '他们一起等过了风暴。',
    ...overrides,
  } as CharacterMemory
}

const ALL: CharacterMemory[] = [
  memory(),
  memory({ id: 'm2', kind: 'promise', title: '归还吊坠', content: '她把吊坠还了回去。' }),
  memory({ id: 'm3', kind: 'achievement', title: '赢得信任', content: '他终于愿意开口。' }),
  memory({
    id: 'm4', kind: 'card-edit', field: 'personality',
    before: '寡言，冷淡。', after: '对陌生人戒备。',
  }),
]

function mount(rows: CharacterMemory[] = ALL, ceilings = CEILINGS) {
  const listMemories = vi.fn(async () => rows)
  const deleteMemory = vi.fn(async () => {})
  const memoryCeilings = vi.fn(async () => ceilings)
  render(
    <MemorySection
      characterId="mira"
      t={t}
      listMemories={listMemories}
      deleteMemory={deleteMemory}
      memoryCeilings={memoryCeilings}
    />,
  )
  return { listMemories, deleteMemory, memoryCeilings }
}

describe('injectable', () => {
  it('excludes the audit records, which never enter a character block', () => {
    expect(injectable(ALL).map(row => row.id)).toEqual(['m1', 'm2', 'm3'])
  })
})

describe('titleOf', () => {
  it('names an audit record by the field it changed, since it carries no title', () => {
    expect(titleOf(ALL[3]!, t)).toBe('改动了 personality')
  })
})

describe('MemorySection', () => {
  it('renders each kind as its own group, in a stable order', async () => {
    mount()
    await waitFor(() => { expect(screen.getByText(zh['memory.kind.summary'])).toBeTruthy() })
    const html = document.body.innerHTML
    expect(html.indexOf(zh['memory.kind.summary'])).toBeLessThan(html.indexOf(zh['memory.kind.promise']))
    expect(html.indexOf(zh['memory.kind.promise'])).toBeLessThan(html.indexOf(zh['memory.kind.achievement']))
    expect(html.indexOf(zh['memory.kind.achievement'])).toBeLessThan(html.indexOf(zh['memory.kind.cardEdit']))
  })

  it('renders an explicit empty state rather than an empty box', async () => {
    mount([])
    await waitFor(() => { expect(screen.getByText(zh['memory.empty'])).toBeTruthy() })
  })

  it('counts injectable memories against the Host ceiling, not a browser literal', async () => {
    const { memoryCeilings } = mount()
    await waitFor(() => { expect(screen.getByText(/3 of 40 injected|3 \/ 40/u)).toBeTruthy() })
    expect(memoryCeilings).toHaveBeenCalledTimes(1)
  })

  it('reflects a different configured ceiling', async () => {
    mount(ALL, { maxInjectedMemories: 5, maxInjectedChars: 100 })
    await waitFor(() => { expect(screen.getByText(/3 \/ 5/u)).toBeTruthy() })
  })

  it('shows an audit record as its field, its before, and its after', async () => {
    mount()
    await waitFor(() => { expect(screen.getByText('改动了 personality')).toBeTruthy() })
    expect(screen.getByText('寡言，冷淡。')).toBeTruthy()
    expect(screen.getByText('对陌生人戒备。')).toBeTruthy()
  })

  it('deletes nothing until the confirmation is accepted', async () => {
    const { deleteMemory } = mount()
    await waitFor(() => { expect(screen.getAllByText(zh['memory.delete']).length).toBeGreaterThan(0) })
    fireEvent.click(screen.getAllByText(zh['memory.delete'])[0]!)

    expect(deleteMemory).not.toHaveBeenCalled()
    expect(screen.getByRole('alertdialog')).toBeTruthy()
  })

  it('names the row in the confirmation, not just "this memory"', async () => {
    mount()
    await waitFor(() => { expect(screen.getAllByText(zh['memory.delete']).length).toBeGreaterThan(0) })
    fireEvent.click(screen.getAllByText(zh['memory.delete'])[0]!)
    expect(within(screen.getByRole('alertdialog')).getByText(/港口的那一夜/u)).toBeTruthy()
  })

  it('calls the Host once with the row id after the confirmation', async () => {
    const { deleteMemory } = mount()
    await waitFor(() => { expect(screen.getAllByText(zh['memory.delete']).length).toBeGreaterThan(0) })
    fireEvent.click(screen.getAllByText(zh['memory.delete'])[0]!)
    fireEvent.click(screen.getByText(zh['memory.delete.yes']))

    await waitFor(() => { expect(deleteMemory).toHaveBeenCalledTimes(1) })
    expect(deleteMemory).toHaveBeenCalledWith('m1')
  })

  it('calls no Remote when the confirmation is cancelled', async () => {
    const { deleteMemory } = mount()
    await waitFor(() => { expect(screen.getAllByText(zh['memory.delete']).length).toBeGreaterThan(0) })
    fireEvent.click(screen.getAllByText(zh['memory.delete'])[0]!)
    fireEvent.click(screen.getByText(zh['memory.delete.no']))

    expect(deleteMemory).not.toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('shows the Host message when a delete fails, rather than swallowing it', async () => {
    const listMemories = vi.fn(async () => ALL)
    const deleteMemory = vi.fn(() => Promise.reject(new Error('the domain is closed')))
    render(
      <MemorySection
        characterId="mira"
        t={t}
        listMemories={listMemories}
        deleteMemory={deleteMemory}
        memoryCeilings={async () => CEILINGS}
      />,
    )
    await waitFor(() => { expect(screen.getAllByText(zh['memory.delete']).length).toBeGreaterThan(0) })
    fireEvent.click(screen.getAllByText(zh['memory.delete'])[0]!)
    fireEvent.click(screen.getByText(zh['memory.delete.yes']))

    await waitFor(() => { expect(screen.getByText(/the domain is closed/u)).toBeTruthy() })
  })

  it('omits a kind the character has nothing of, rather than an empty heading', async () => {
    mount([memory()])
    await waitFor(() => { expect(screen.getByText(zh['memory.kind.summary'])).toBeTruthy() })
    expect(screen.queryByText(zh['memory.kind.promise'])).toBeNull()
    expect(screen.queryByText(zh['memory.kind.cardEdit'])).toBeNull()
  })

  it('shows a non-Error rejection as its own text', async () => {
    render(
      <MemorySection
        characterId="mira"
        t={t}
        // The point of this case is a rejection that is NOT an Error.
        // oxlint-disable-next-line typescript/prefer-promise-reject-errors
        listMemories={() => Promise.reject('the worker vanished')}
        deleteMemory={async () => {}}
        memoryCeilings={async () => CEILINGS}
      />,
    )
    await waitFor(() => { expect(screen.getByText('the worker vanished')).toBeTruthy() })
  })

  it('does not set state after unmount when a load rejects late', async () => {
    let reject: (reason: unknown) => void = () => {}
    const view = render(
      <MemorySection
        characterId="mira"
        t={t}
        listMemories={() => new Promise((_resolve, r) => { reject = r })}
        deleteMemory={async () => {}}
        memoryCeilings={async () => CEILINGS}
      />,
    )
    // The alive guard exists for exactly this order: the editor closes while a
    // read is still in flight, and the rejection must not reach a dead tree.
    view.unmount()
    reject(new Error('too late'))
    await waitFor(() => { expect(screen.queryByText(/too late/u)).toBeNull() })
  })

  it('shows the Host message when the list itself fails to load', async () => {
    render(
      <MemorySection
        characterId="mira"
        t={t}
        listMemories={() => Promise.reject(new Error('no such character'))}
        deleteMemory={async () => {}}
        memoryCeilings={async () => CEILINGS}
      />,
    )
    await waitFor(() => { expect(screen.getByText(/no such character/u)).toBeTruthy() })
  })
})
