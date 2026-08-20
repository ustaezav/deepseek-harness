/**
 * `renderCardPrompt` is what the model actually reads, so these tests pin the
 * text rather than the fact that a function was called: block order, which
 * fields are dropped, and the macro expansion that keeps a foreign card from
 * failing every assembly.
 */

import { describe, expect, it } from 'vitest'
import { SceneEntryId } from '@deepseek-ai/dsh-roleplay-scene'
import type { CharacterCard } from '@deepseek-ai/dsh-roleplay-character'
import { CharacterId } from '@deepseek-ai/dsh-roleplay-character'
import { renderCardPrompt } from '../src/render.ts'

function card(overrides: Partial<CharacterCard> = {}): CharacterCard {
  return {
    id: CharacterId('mira'),
    name: 'Mira',
    description: 'A harbour navigator.',
    personality: 'Terse, dry.',
    scenario: 'A storm is coming in.',
    first_mes: 'You are late.',
    mes_example: '{{user}}: Where now?\n{{char}}: North.',
    alternate_greetings: [],
    tags: [],
    creator: '',
    character_version: '1',
    initialScene: [{ id: SceneEntryId('a'), type: 'location', name: 'Harbour', description: '' }],
    extensions: {},
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  }
}

describe('renderCardPrompt', () => {
  it('renders a full card as stable, ordered text', () => {
    expect(renderCardPrompt(card(), 'Ren')).toMatchInlineSnapshot(`
      "You are Mira.

      Description:
      A harbour navigator.

      Personality:
      Terse, dry.

      Scenario:
      A storm is coming in.

      Example dialogue:
      Ren: Where now?
      Mira: North."
    `)
  })

  it('is a pure function of its inputs', () => {
    expect(renderCardPrompt(card(), 'Ren')).toBe(renderCardPrompt(card(), 'Ren'))
  })

  it('leads with the card own system_prompt when it carries one', () => {
    const text = renderCardPrompt(card({
      system_prompt: 'Never break character.',
      description: '',
      personality: '',
      scenario: '',
      mes_example: '',
    }), 'Ren')
    expect(text).toBe('Never break character.\n\nYou are Mira.')
  })

  it('drops every empty field rather than rendering an empty heading', () => {
    const text = renderCardPrompt(card({
      description: '',
      personality: '   ',
      scenario: '',
      mes_example: '',
    }), 'Ren')
    expect(text).toBe('You are Mira.')
  })

  it('renders nothing for a card with no content at all', () => {
    expect(renderCardPrompt(card({
      name: '',
      description: '',
      personality: '',
      scenario: '',
      mes_example: '',
    }), 'Ren')).toBe('')
  })

  it('expands the card macros, including spaced forms, in every field', () => {
    const text = renderCardPrompt(card({
      description: '{{char}} sails with {{ user }}.',
      personality: '',
      scenario: '',
      mes_example: '',
    }), 'Ren')
    expect(text).toBe('You are Mira.\n\nDescription:\nMira sails with Ren.')
  })

  it('leaves a macro it does not own for the prompt registry to resolve or reject', () => {
    const text = renderCardPrompt(card({
      description: 'Running on {{model}}.',
      personality: '',
      scenario: '',
      mes_example: '',
    }), 'Ren')
    expect(text).toContain('{{model}}')
  })

  it('omits post_history_instructions, which belong after the history', () => {
    const text = renderCardPrompt(card({ post_history_instructions: 'Stay terse.' }), 'Ren')
    expect(text).not.toContain('Stay terse.')
  })
})
