// @vitest-environment jsdom
/**
 * The gate as a person uses it: nothing is pre-accepted, applying sends only
 * what was checked, cancelling writes nothing, and a failed apply keeps the
 * checkbox state so a retry is one click.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { MemoryGate } from '../src/client/MemoryGate.tsx'
import type { AcceptedProposal, MemoryProposal } from '../src/client/memory-slots.ts'
import type { RoleplayPanelBodyProps } from '../src/client/slots.ts'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t = makeTranslate(zh) as RoleplayPanelBodyProps['t']

function proposal(overrides: Partial<MemoryProposal> = {}): MemoryProposal {
  return {
    characterId: 'mira',
    memories: [
      { kind: 'summary', title: '港口的那一夜', content: '他们一起等过了风暴。' },
      { kind: 'promise', title: '归还吊坠', content: '她把吊坠还了回去。' },
      { kind: 'achievement', title: '赢得信任', content: '他终于愿意开口。' },
    ],
    cardEdits: [
      { field: 'personality', before: '寡言，冷淡。', after: '对陌生人戒备，对熟人温和。', reason: '她这次卸下了防备。' },
    ],
    ...overrides,
  } as MemoryProposal
}

function mount(overrides: { proposal?: MemoryProposal; onApply?: (accepted: AcceptedProposal) => Promise<void> } = {}) {
  const onApply = vi.fn(overrides.onApply ?? (async () => {}))
  const onClose = vi.fn()
  render(
    <MemoryGate
      proposal={overrides.proposal ?? proposal()}
      t={t}
      onApply={onApply}
      onClose={onClose}
    />,
  )
  return { onApply, onClose }
}

const boxes = () => screen.getAllByRole<HTMLInputElement>('checkbox')
const applyButton = () => screen.getByRole<HTMLButtonElement>('button', { name: /保存所选/u })

describe('MemoryGate', () => {
  it('opens with every box unchecked, because a gate that pre-accepts is not a gate', () => {
    mount()
    expect(boxes()).toHaveLength(4)
    expect(boxes().every(box => !box.checked)).toBe(true)
  })

  it('offers no apply until something is checked', () => {
    mount()
    expect(applyButton().disabled).toBe(true)
  })

  it('states what acceptance grants, above the list', () => {
    mount()
    expect(screen.getByText(zh['memory.standing'])).toBeTruthy()
  })

  it('sends exactly the checked parts, and the character the proposal is about', async () => {
    const { onApply } = mount()
    fireEvent.click(boxes()[0]!)
    fireEvent.click(boxes()[2]!)
    fireEvent.click(applyButton())

    await waitFor(() => { expect(onApply).toHaveBeenCalledTimes(1) })
    expect(onApply.mock.calls[0]?.[0] as unknown).toEqual({
      characterId: 'mira',
      memories: [
        { kind: 'summary', title: '港口的那一夜', content: '他们一起等过了风暴。' },
        { kind: 'achievement', title: '赢得信任', content: '他终于愿意开口。' },
      ],
      cardEdits: [],
    })
  })

  it('sends a checked card edit as field and after alone, never a before it read', async () => {
    const { onApply } = mount()
    fireEvent.click(boxes()[3]!)
    fireEvent.click(applyButton())

    await waitFor(() => { expect(onApply).toHaveBeenCalledTimes(1) })
    expect((onApply.mock.calls[0]?.[0] as unknown as AcceptedProposal).cardEdits).toEqual([
      { field: 'personality', after: '对陌生人戒备，对熟人温和。' },
    ])
  })

  it('counts what is checked against what was offered', () => {
    mount()
    fireEvent.click(boxes()[0]!)
    expect(screen.getByRole('button', { name: '保存所选（1 / 4）' })).toBeTruthy()
  })

  it('unchecks a box that is clicked twice', () => {
    mount()
    fireEvent.click(boxes()[0]!)
    fireEvent.click(boxes()[0]!)
    expect(applyButton().disabled).toBe(true)
  })

  it('writes nothing when cancelled', () => {
    const { onApply, onClose } = mount()
    fireEvent.click(boxes()[0]!)
    fireEvent.click(screen.getByRole('button', { name: zh['memory.action.cancel'] }))
    expect(onApply).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows a card edit as the stored value beside the proposed one', () => {
    mount()
    expect(screen.getByText('寡言，冷淡。')).toBeTruthy()
    expect(screen.getByText('对陌生人戒备，对熟人温和。')).toBeTruthy()
  })

  it('says the memories take effect in the next session, not this one', async () => {
    mount()
    fireEvent.click(boxes()[0]!)
    fireEvent.click(applyButton())
    await waitFor(() => { expect(screen.getByText(zh['memory.done.next'])).toBeTruthy() })
  })

  it('keeps the checkbox state when the apply fails, so a retry is one click', async () => {
    const { onApply } = mount({
      onApply: () => Promise.reject(new Error('the session now plays another character')),
    })
    fireEvent.click(boxes()[0]!)
    fireEvent.click(applyButton())

    await waitFor(() => {
      expect(screen.getByText(/the session now plays another character/u)).toBeTruthy()
    })
    expect(boxes()[0]?.checked).toBe(true)
    expect(onApply).toHaveBeenCalledTimes(1)
  })

  it('shows a non-Error rejection as its own text', async () => {
    // The point of this case is a rejection that is NOT an Error.
    // oxlint-disable-next-line typescript/prefer-promise-reject-errors
    mount({ onApply: () => Promise.reject('the connection dropped') })
    fireEvent.click(boxes()[0]!)
    fireEvent.click(applyButton())
    await waitFor(() => {
      expect(screen.getByText(/the connection dropped/u)).toBeTruthy()
    })
  })

  it('renders a proposal that carries only card edits', () => {
    mount({ proposal: proposal({ memories: [] }) })
    expect(screen.queryByText(zh['memory.section.memories'])).toBeNull()
    expect(screen.getByText(zh['memory.section.cardEdits'])).toBeTruthy()
  })

  it('shows the no-op message and offers no apply for an empty proposal', () => {
    mount({ proposal: proposal({ memories: [], cardEdits: [] }) })
    expect(screen.getByText(zh['memory.empty'])).toBeTruthy()
    expect(screen.queryByRole('button', { name: /保存所选/u })).toBeNull()
  })

  it('omits a group the proposal has nothing for', () => {
    mount({ proposal: proposal({ cardEdits: [] }) })
    expect(screen.queryByText(zh['memory.section.cardEdits'])).toBeNull()
    expect(screen.getByText(zh['memory.section.memories'])).toBeTruthy()
  })
})
