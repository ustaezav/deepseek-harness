// @vitest-environment jsdom
/**
 * The pin set's persistence and its toggle. The store is the only thing that
 * survives a reload here, so the round-trip is what the test is about.
 */
import { describe, expect, it } from 'vitest'
import { createPinStore, togglePin } from '../src/client/pins.ts'

describe('togglePin', () => {
  it('appends a new pin, so the sidebar keeps pin order rather than library order', () => {
    expect(togglePin(['mira'], 'juno')).toEqual(['mira', 'juno'])
  })

  it('removes a pin already held, leaving the order of the rest intact', () => {
    expect(togglePin(['mira', 'juno', 'ada'], 'juno')).toEqual(['mira', 'ada'])
  })
})

describe('createPinStore', () => {
  it('restores what a previous browser session pinned', () => {
    const first = createPinStore()
    first.set(['mira', 'juno'])
    // A fresh store stands for the next page load: the pins are a browser
    // preference, and losing them on reload would make the feature pointless.
    expect(createPinStore().getSnapshot()).toEqual(['mira', 'juno'])
    first.set([])
    expect(createPinStore().getSnapshot()).toEqual([])
  })
})
