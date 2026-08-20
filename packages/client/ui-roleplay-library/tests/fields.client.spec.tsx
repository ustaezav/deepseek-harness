// @vitest-environment jsdom
/**
 * The form atoms: what a person sees, what a label is bound to, and what a
 * comma-separated line becomes once it is stored.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ListField, TextAreaField, TextField, splitList } from '../src/client/Field.tsx'

afterEach(cleanup)

/** The labelled control, typed for the value reads below. */
const field = (label: string): HTMLInputElement =>
  screen.getByLabelText(label) as HTMLInputElement

describe('splitList', () => {
  it('trims each segment and drops the empty ones a trailing comma leaves', () => {
    expect(splitList('sailor, storm , ')).toEqual(['sailor', 'storm'])
  })

  it('is empty for a blank line rather than one empty string', () => {
    expect(splitList('  ')).toEqual([])
  })
})

describe('TextField', () => {
  it('binds its label to the input, so clicking the label focuses it', () => {
    render(<TextField label="名称" value="Mira" onChange={vi.fn()} />)
    expect(field('名称').value).toBe('Mira')
  })

  it('reports every edit to its owner', () => {
    const onChange = vi.fn()
    render(<TextField label="名称" value="Mira" onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('名称'), { target: { value: 'Mira Vell' } })
    expect(onChange).toHaveBeenCalledWith('Mira Vell')
  })

  it('shows a hint only when it has one', () => {
    const { rerender } = render(<TextField label="标签" value="" onChange={vi.fn()} />)
    expect(screen.queryByText('用逗号分隔')).toBeNull()
    rerender(<TextField label="标签" value="" hint="用逗号分隔" onChange={vi.fn()} />)
    expect(screen.getByText('用逗号分隔')).toBeTruthy()
  })

  it('associates a caller-owned suggestion list without restricting the value', () => {
    render(<TextField label="类型" value="" listId="types" onChange={vi.fn()} />)
    expect(field('类型').getAttribute('list')).toBe('types')
  })
})

describe('TextAreaField', () => {
  it('binds its label and reports edits', () => {
    const onChange = vi.fn()
    render(<TextAreaField label="角色描述" value="old" onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('角色描述'), { target: { value: 'new' } })
    expect(onChange).toHaveBeenCalledWith('new')
  })

  it('shows a hint when given one', () => {
    render(<TextAreaField label="指令" value="" hint="覆盖优先" onChange={vi.fn()} />)
    expect(screen.getByText('覆盖优先')).toBeTruthy()
  })
})

describe('ListField', () => {
  it('shows a stored list as one editable line', () => {
    render(<ListField label="标签" value={['sailor', 'storm']} onChange={vi.fn()} />)
    expect(field('标签').value).toBe('sailor, storm')
  })

  it('stores the parsed segments, not the raw line', () => {
    const onChange = vi.fn()
    render(<ListField label="标签" value={[]} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('标签'), { target: { value: 'a, b ,' } })
    expect(onChange).toHaveBeenCalledWith(['a', 'b'])
  })

  it('passes a hint through to the field it wraps', () => {
    render(<ListField label="标签" value={[]} hint="用逗号分隔" onChange={vi.fn()} />)
    expect(screen.getByText('用逗号分隔')).toBeTruthy()
  })
})
