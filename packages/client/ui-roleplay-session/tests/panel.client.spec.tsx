// @vitest-environment jsdom
/**
 * The panel as a person uses it: it shows what the session already plays,
 * saving sends the whole selection, an untouched panel offers no save, and a
 * selection recorded elsewhere replaces the draft rather than being
 * overwritten by it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { RoleplayPanel, sameSelection, toggle } from '../src/client/RoleplayPanel.tsx'
import type { RoleplayPanelBodyProps, RoleplaySelection } from '../src/client/slots.ts'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t = makeTranslate(zh) as RoleplayPanelBodyProps['t']

function selection(overrides: Partial<RoleplaySelection> = {}): RoleplaySelection {
  return {
    characterId: null,
    lorebookIds: [],
    rulesetEnabled: true,
    rulesetOverride: null,
    ...overrides,
  }
}

function mount(
  live: RoleplaySelection | null | undefined,
  overrides: Partial<RoleplayPanelBodyProps> = {},
) {
  const save = vi.fn(async () => {})
  const props = { ...baseProps, live, save, ...overrides } as RoleplayPanelBodyProps
  const view = render(<RoleplayPanel {...props} />)
  return { save, view }
}

/** The card picker, once the catalogs have loaded. */
async function cardPicker(): Promise<HTMLSelectElement> {
  const select = screen.getByLabelText(zh['character.label']) as HTMLSelectElement
  await waitFor(() => { expect(select.options.length).toBeGreaterThan(1) })
  return select
}

const saveButton = () => screen.getByRole('button', { name: zh['action.save'] })

/**
 * Re-render the mounted panel with a different live selection, which is what
 * a projection frame from elsewhere looks like to this component.
 * @param view - the mounted render result.
 * @param live - the selection the projection now carries.
 */
function rerender(view: ReturnType<typeof mount>['view'], live: RoleplaySelection): void {
  view.rerender(<RoleplayPanel {...baseProps} live={live} />)
}

/** The props every mount shares; a test overrides only what it is about. */
const baseProps = {
  t,
  listCharacters: async () => [{ id: 'mira', name: 'Mira' }, { id: 'kai', name: 'Kai' }],
  listLorebooks: async () => [{ id: 'harbour', name: 'Harbour' }],
  save: async () => {},
  propose: async () => ({ characterId: 'mira', memories: [], cardEdits: [] }),
  applyMemories: async () => {},
} as unknown as RoleplayPanelBodyProps

describe('sameSelection', () => {
  it('treats a reordered list as a different selection, because order is recorded', () => {
    expect(sameSelection(
      selection({ lorebookIds: ['a', 'b'] }),
      selection({ lorebookIds: ['b', 'a'] }),
    )).toBe(false)
  })

  it('treats field-by-field equal selections as equal', () => {
    expect(sameSelection(
      selection({ characterId: 'mira', lorebookIds: ['harbour'] }),
      selection({ characterId: 'mira', lorebookIds: ['harbour'] }),
    )).toBe(true)
  })
})

describe('toggle', () => {
  it('adds in catalog order rather than click order, so equal ticks record equally', () => {
    expect(toggle(['c'], 'a', ['a', 'b', 'c'])).toEqual(['a', 'c'])
  })

  it('removes a member that is already selected', () => {
    expect(toggle(['a', 'c'], 'a', ['a', 'b', 'c'])).toEqual(['c'])
  })
})

describe('RoleplayPanel', () => {
  it('shows the selection the session already carries', async () => {
    mount(selection({ characterId: 'kai', rulesetOverride: 'Narrate.' }))

    expect((await cardPicker()).value).toBe('kai')
    expect(screen.getByLabelText(zh['ruleset.label'])).toHaveProperty('value', 'Narrate.')
  })

  it('offers no save until something is changed', async () => {
    mount(selection({ characterId: 'mira' }))
    await cardPicker()

    expect(saveButton().hasAttribute('disabled')).toBe(true)
  })

  it('sends the whole selection, not a patch', async () => {
    const { save } = mount(selection({ characterId: 'mira', lorebookIds: ['harbour'] }))
    fireEvent.change(await cardPicker(), { target: { value: 'kai' } })
    fireEvent.click(saveButton())

    await waitFor(() => {
      expect(save).toHaveBeenCalledWith({
        characterId: 'kai',
        lorebookIds: ['harbour'],
        rulesetEnabled: true,
        rulesetOverride: null,
      })
    })
  })

  it('records no card when the empty option is chosen', async () => {
    const { save } = mount(selection({ characterId: 'mira' }))
    fireEvent.change(await cardPicker(), { target: { value: '' } })
    fireEvent.click(saveButton())

    await waitFor(() => { expect(save).toHaveBeenCalledWith(selection()) })
  })

  it('records an emptied ruleset box as null, which keeps the built-in text', async () => {
    const { save } = mount(selection({ characterId: 'mira', rulesetOverride: 'Narrate.' }))
    await cardPicker()
    fireEvent.change(screen.getByLabelText(zh['ruleset.label']), { target: { value: '' } })
    fireEvent.click(saveButton())

    // `null` and `''` are different choices: one keeps the built-in ruleset,
    // the other would make the session's whole system prompt empty.
    await waitFor(() => {
      expect(save).toHaveBeenCalledWith(selection({ characterId: 'mira' }))
    })
  })

  it('says what the session falls back to when the ruleset is turned off', async () => {
    mount(selection({ characterId: 'mira' }))
    await cardPicker()
    fireEvent.click(screen.getByLabelText(zh['ruleset.toggle']))

    expect(screen.getByText(zh['ruleset.off'])).toBeTruthy()
  })

  it('records the ruleset turned off', async () => {
    const { save } = mount(selection({ characterId: 'mira' }))
    await cardPicker()
    fireEvent.click(screen.getByLabelText(zh['ruleset.toggle']))
    fireEvent.click(saveButton())

    await waitFor(() => {
      expect(save).toHaveBeenCalledWith(selection({ characterId: 'mira', rulesetEnabled: false }))
    })
  })

  it('discards the draft on request', async () => {
    mount(selection({ characterId: 'mira' }))
    fireEvent.change(await cardPicker(), { target: { value: 'kai' } })
    fireEvent.click(screen.getByRole('button', { name: zh['action.reset'] }))

    expect((await cardPicker()).value).toBe('mira')
  })

  it('replaces the draft when a selection is recorded elsewhere', async () => {
    const { view } = mount(selection({ characterId: 'mira' }))
    fireEvent.change(await cardPicker(), { target: { value: 'kai' } })
    rerender(view, selection({ characterId: 'mira', rulesetOverride: 'From elsewhere.' }))

    // The projection is the authority: the externally recorded selection wins
    // over what was typed here, rather than being silently overwritten by it.
    await waitFor(() => { expect(screen.getByLabelText(zh['character.label'])).toHaveProperty('value', 'mira') })
    expect(screen.getByLabelText(zh['ruleset.label'])).toHaveProperty('value', 'From elsewhere.')
  })

  it('shows what the Host said when a save is refused', async () => {
    mount(selection(), {
      save: vi.fn(async () => { throw new Error('no character card') }),
    })
    fireEvent.change(await cardPicker(), { target: { value: 'mira' } })
    fireEvent.click(saveButton())

    // The Host's own message, not a generic failure: it names the record the
    // selection could not resolve.
    expect(await screen.findByText(/no character card/u)).toBeTruthy()
  })

  it('explains an empty library instead of showing a picker with nothing in it', async () => {
    mount(selection(), { listCharacters: async () => [] })

    expect(await screen.findByText(zh['character.empty'])).toBeTruthy()
  })
})

describe('the memory trigger', () => {
  it('is disabled with no character selected, and says why', () => {
    mount(selection())
    const trigger = screen.getByRole<HTMLButtonElement>('button', { name: zh['memory.trigger'] })
    expect(trigger.disabled).toBe(true)
    expect(trigger.title).toBe(zh['memory.trigger.disabled'])
  })

  it('opens the gate on the character this session plays', async () => {
    const propose = vi.fn(async () => ({ characterId: 'mira', memories: [], cardEdits: [] }))
    mount(selection({ characterId: 'mira' }), { propose } as never)
    fireEvent.click(screen.getByRole('button', { name: zh['memory.trigger'] }))

    await waitFor(() => { expect(screen.getByRole('dialog')).toBeTruthy() })
    expect(propose).toHaveBeenCalledTimes(1)
  })

  it('drops the proposal when the gate is dismissed, so a later trigger asks the Host again', async () => {
    const propose = vi.fn(async () => ({ characterId: 'mira', memories: [], cardEdits: [] }))
    mount(selection({ characterId: 'mira' }), { propose } as never)
    fireEvent.click(screen.getByRole('button', { name: zh['memory.trigger'] }))
    await waitFor(() => { expect(screen.getByRole('dialog')).toBeTruthy() })

    // The body's dismiss, not the header's; both carry the same label, and only
    // the body one is reachable by its visible text.
    fireEvent.click(screen.getByText(zh['memory.action.close']))
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull() })

    // A dismissed proposal is discarded rather than held: re-opening the gate
    // must reflect the session as it stands now, not as it stood before.
    fireEvent.click(screen.getByRole('button', { name: zh['memory.trigger'] }))
    await waitFor(() => { expect(screen.getByRole('dialog')).toBeTruthy() })
    expect(propose).toHaveBeenCalledTimes(2)
  })

  it('shows the Host message verbatim when the extraction fails, and stays usable', async () => {
    const propose = vi.fn(() => Promise.reject(new Error('this character has not spoken yet')))
    mount(selection({ characterId: 'mira' }), { propose })
    fireEvent.click(screen.getByRole('button', { name: zh['memory.trigger'] }))

    await waitFor(() => {
      expect(screen.getByText(/this character has not spoken yet/u)).toBeTruthy()
    })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: zh['memory.trigger'] }).disabled)
      .toBe(false)
  })

  it('discards a held proposal when the live selection moves to another character', async () => {
    const propose = vi.fn(async () => ({ characterId: 'mira', memories: [], cardEdits: [] }))
    const applyMemories = vi.fn(async () => {})
    const props = {
      ...baseProps, live: selection({ characterId: 'mira' }), propose, applyMemories,
    } as unknown as RoleplayPanelBodyProps
    const view = render(<RoleplayPanel {...props} />)
    fireEvent.click(screen.getByRole('button', { name: zh['memory.trigger'] }))
    await waitFor(() => { expect(screen.getByRole('dialog')).toBeTruthy() })

    // A proposal is only ever applicable to the character it was generated
    // about; the Host would reject it, and filling in a gate that cannot be
    // applied wastes the person's attention.
    view.rerender(<RoleplayPanel {...props} live={selection({ characterId: 'kai' })} />)
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull() })
    expect(applyMemories).not.toHaveBeenCalled()
  })
})
