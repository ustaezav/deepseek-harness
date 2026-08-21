// @vitest-environment jsdom
/**
 * Both record editors. What is asserted is what a person can and cannot do:
 * a nameless record cannot be saved, an edit reports a patch rather than a
 * whole record, and the fields kept from an import are visible but not
 * editable — the whole reason they survive a round trip.
 */
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { CharacterCardInput, Lorebook } from '@deepseek-ai/dsh-roleplay-character/types'
import { CharacterEditor, isSavableCharacter } from '../src/client/CharacterEditor.tsx'
import { LorebookEditor, isSavableLorebook } from '../src/client/LorebookEditor.tsx'
import { blankCharacter, blankLorebook } from '../src/client/drafts.ts'
import type { Translate } from '../src/client/slots.ts'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t = makeTranslate(zh) as Translate

function card(overrides: Partial<CharacterCardInput> = {}): CharacterCardInput {
  return { ...blankCharacter('mira', 'Mira'), ...overrides }
}

function book(overrides: Partial<Lorebook> = {}): Lorebook {
  return { ...blankLorebook('harbour', 'Harbour'), ...overrides }
}

const saveButton = () => screen.getByText(zh['action.save'])
/** Whether the save control is currently unavailable. */
const saveDisabled = () => saveButton().hasAttribute('disabled')

describe('save gating', () => {
  it('refuses a nameless card, matching what the Host would reject', () => {
    expect(isSavableCharacter(card({ name: '  ' }))).toBe(false)
    expect(isSavableCharacter(card())).toBe(true)
  })

  it('refuses a nameless lorebook', () => {
    expect(isSavableLorebook(book({ name: '' }))).toBe(false)
    expect(isSavableLorebook(book())).toBe(true)
  })
})

describe('CharacterEditor', () => {
  function mount(draft = card(), overrides: Partial<ComponentProps<typeof CharacterEditor>> = {}) {
    const props = {
      draft,
      t,
      newId: () => 'minted',
      saving: false,
      onPatch: vi.fn(),
      onSave: vi.fn(),
      onCancel: vi.fn(),
      memories: {
        listMemories: async () => [],
        deleteMemory: async () => {},
        memoryCeilings: async () => ({ maxInjectedMemories: 40, maxInjectedChars: 12_000 }),
      },
      ...overrides,
    }
    render(<CharacterEditor {...props} />)
    return props
  }

  it('reports a single-field patch, not the whole record', () => {
    const props = mount()
    fireEvent.change(screen.getByLabelText(zh['character.field.description']), {
      target: { value: 'A harbour navigator.' },
    })
    expect(props.onPatch).toHaveBeenCalledWith({ description: 'A harbour navigator.' })
  })

  it('cannot be saved while the name is blank', () => {
    mount(card({ name: '' }))
    expect(saveDisabled()).toBe(true)
  })

  it('cannot be saved while a save is already in flight', () => {
    mount(card(), { saving: true })
    expect(saveDisabled()).toBe(true)
  })

  it('commits through the form, so Enter in a field saves', () => {
    const props = mount()
    fireEvent.click(saveButton())
    expect(props.onSave).toHaveBeenCalledTimes(1)
  })

  it('abandons the draft on cancel', () => {
    const props = mount()
    fireEvent.click(screen.getByText(zh['action.cancel']))
    expect(props.onCancel).toHaveBeenCalledTimes(1)
  })

  it('shows imported fields without offering to edit them', () => {
    mount(card({ extensions: { depth_prompt: { depth: 4 } } }))
    const shown = screen.getByText(/depth_prompt/u)
    expect(shown.tagName).toBe('PRE')
    expect(shown.querySelector('input, textarea')).toBeNull()
  })

  it('says so when a card carries no imported fields', () => {
    mount()
    expect(screen.getByText(zh['extensions.empty'])).toBeTruthy()
  })

  it('edits the opening scene through the same row list the scene panel uses', () => {
    const props = mount()
    fireEvent.click(screen.getByText(zh['action.addRow']))
    expect(props.onPatch).toHaveBeenCalledWith({
      initialScene: [{ id: 'minted', type: 'character', name: '', description: '' }],
    })
  })
})

describe('LorebookEditor', () => {
  const entry = (id: string, keys: string[]): Lorebook['entries'][number] => ({
    id: id as Lorebook['entries'][number]['id'],
    keys,
    content: '',
    enabled: true,
    insertionOrder: 0,
    extensions: {},
  })

  function mount(draft = book(), overrides: Partial<ComponentProps<typeof LorebookEditor>> = {}) {
    const props = {
      draft,
      t,
      newId: () => 'minted',
      saving: false,
      onPatch: vi.fn(),
      onSave: vi.fn(),
      onCancel: vi.fn(),
      ...overrides,
    }
    render(<LorebookEditor {...props} />)
    return props
  }

  it('explains an empty entry list instead of showing nothing', () => {
    mount()
    expect(screen.getByText(zh['lorebook.entries.empty'])).toBeTruthy()
  })

  it('appends a new entry last, enabled, with its order following the list', () => {
    const props = mount(book({ entries: [entry('a', ['tide'])] }))
    fireEvent.click(screen.getByText(zh['action.addRow']))
    expect(props.onPatch).toHaveBeenCalledWith({
      entries: [
        entry('a', ['tide']),
        { id: 'minted', keys: [], content: '', enabled: true, insertionOrder: 1, extensions: {} },
      ],
    })
  })

  it('stores keywords as parsed segments', () => {
    const props = mount(book({ entries: [entry('a', [])] }))
    fireEvent.change(screen.getByLabelText(zh['lorebook.field.keys']), {
      target: { value: 'tide, dusk' },
    })
    expect(props.onPatch).toHaveBeenCalledWith({
      entries: [{ ...entry('a', ['tide', 'dusk']) }],
    })
  })

  it('disables one entry without removing it, so its text is kept', () => {
    const props = mount(book({ entries: [entry('a', ['tide'])] }))
    fireEvent.click(screen.getByLabelText(zh['lorebook.field.enabled']))
    expect(props.onPatch).toHaveBeenCalledWith({
      entries: [{ ...entry('a', ['tide']), enabled: false }],
    })
  })

  it('reorders and removes entries', () => {
    const rows = [entry('a', ['tide']), entry('b', ['dusk'])]
    const props = mount(book({ entries: rows }))
    fireEvent.click(screen.getAllByLabelText(zh['action.moveDown'])[0] as HTMLButtonElement)
    expect(props.onPatch).toHaveBeenCalledWith({ entries: [rows[1], rows[0]] })
    fireEvent.click(screen.getAllByLabelText(zh['action.removeRow'])[1] as HTMLButtonElement)
    expect(props.onPatch).toHaveBeenCalledWith({ entries: [rows[0]] })
  })

  it('cannot be saved while the name is blank or a save is in flight', () => {
    const { unmount } = render(
      <LorebookEditor
        draft={book({ name: '' })}
        t={t}
        newId={() => 'minted'}
        saving={false}
        onPatch={vi.fn()}
        onSave={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    expect(saveDisabled()).toBe(true)
    unmount()
    mount(book(), { saving: true })
    expect(saveDisabled()).toBe(true)
  })

  it('commits and abandons through its two actions', () => {
    const props = mount()
    fireEvent.click(saveButton())
    expect(props.onSave).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByText(zh['action.cancel']))
    expect(props.onCancel).toHaveBeenCalledTimes(1)
  })
})
