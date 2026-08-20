// @vitest-environment jsdom
/**
 * The scene panel as a person meets it: it shows the folded scene grouped by
 * the kinds the model chose, and the re-seed says what it will overwrite
 * before it runs.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { ScenePanel, groupByType, overwrittenBy } from '../src/client/ScenePanel.tsx'
import type { ScenePanelBodyProps, SceneRow } from '../src/client/slots.ts'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t = makeTranslate(zh) as ScenePanelBodyProps['t']

function row(id: string, type: string, name: string, description = ''): SceneRow {
  return { id, type, name, description }
}

const SCENE = [
  row('mira', 'character', 'Mira', 'At the rail.'),
  row('teo', 'character', 'Teo', 'Coiling rope.'),
  row('harbour', 'location', 'Kelmarrow harbour', 'Fog and low tide.'),
]

function mount(live: SceneRow[] | undefined, overrides: Partial<ScenePanelBodyProps> = {}) {
  const reseed = vi.fn(async () => {})
  const openingScene = vi.fn(async () => [] as SceneRow[])
  const props = { t, live, reseed, openingScene, ...overrides } as ScenePanelBodyProps
  return { reseed, openingScene, view: render(<ScenePanel {...props} />) }
}

describe('groupByType', () => {
  it('groups consecutive entries and keeps the projection\'s own order', () => {
    expect(groupByType(SCENE)).toEqual([
      { type: 'character', rows: [SCENE[0], SCENE[1]] },
      { type: 'location', rows: [SCENE[2]] },
    ])
  })

  it('groups nothing for an empty scene', () => {
    expect(groupByType([])).toEqual([])
  })
})

describe('overwrittenBy', () => {
  it('names only the live entries the card would replace', () => {
    const opening = [row('mira', 'character', 'Mira', 'Opening.')]
    expect(overwrittenBy(SCENE, opening)).toEqual([SCENE[0]])
  })

  it('names nothing when the card touches no live entry', () => {
    expect(overwrittenBy(SCENE, [row('nobody', 'character', 'Nobody')])).toEqual([])
  })
})

describe('scene panel', () => {
  it('says the scene is empty rather than showing an empty frame', () => {
    mount([])
    expect(screen.getByText(zh['view.empty'])).toBeDefined()
  })

  it('treats an absent projection as an empty scene rather than failing', () => {
    mount(undefined)
    expect(screen.getByText(zh['view.empty'])).toBeDefined()
  })

  it('shows every entry under the kind the model chose for it', () => {
    mount(SCENE)
    expect(screen.getByText('character')).toBeDefined()
    expect(screen.getByText('location')).toBeDefined()
    expect(screen.getByText('Mira')).toBeDefined()
    expect(screen.getByText('Fog and low tide.')).toBeDefined()
  })

  it('offers no re-seed while the session plays no card', async () => {
    mount(SCENE)
    await waitFor(() => { expect(screen.getByText(zh['reseed.none'])).toBeDefined() })
    expect(screen.getByRole('button', { name: zh['reseed.action'] })).toHaveProperty('disabled', true)
  })

  it('names the entries a re-seed would overwrite before running it', async () => {
    const opening = [row('mira', 'character', 'Mira', 'Opening.')]
    mount(SCENE, { openingScene: vi.fn(async () => opening) })
    const action = await waitFor(() => screen.getByRole('button', { name: zh['reseed.action'] }))
    fireEvent.click(action)
    expect(screen.getByText('这会用角色卡的开场状态覆盖 1 项现有内容：Mira。其余内容保持不变。')).toBeDefined()
    expect(screen.getByText(zh['reseed.acknowledge'])).toBeDefined()
  })

  it('will not re-seed until the overwrite is acknowledged', async () => {
    const opening = [row('mira', 'character', 'Mira', 'Opening.')]
    const bench = mount(SCENE, { openingScene: vi.fn(async () => opening) })
    fireEvent.click(await waitFor(() => screen.getByRole('button', { name: zh['reseed.action'] })))
    const confirm = screen.getByRole('button', { name: zh['reseed.confirm'] })
    expect(confirm).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: zh['reseed.confirm'] }))
    await waitFor(() => { expect(bench.reseed).toHaveBeenCalledOnce() })
  })

  it('shows what the Host said when a re-seed fails', async () => {
    const opening = [row('mira', 'character', 'Mira', 'Opening.')]
    mount(SCENE, {
      openingScene: vi.fn(async () => opening),
      reseed: vi.fn(async () => { throw new Error('plays no character card') }),
    })
    fireEvent.click(await waitFor(() => screen.getByRole('button', { name: zh['reseed.action'] })))
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: zh['reseed.confirm'] }))
    await waitFor(() => { expect(screen.getByText(/plays no character card/)).toBeDefined() })
  })

  it('shows what the Host said when the opening scene cannot be read', async () => {
    mount(SCENE, { openingScene: vi.fn(async () => { throw new Error('carrier closed') }) })
    await waitFor(() => { expect(screen.getByText(/carrier closed/)).toBeDefined() })
  })
})
