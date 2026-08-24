/**
 * The opening parser is the validation boundary between model JSON and two
 * durable writers: the greeting becomes a logged assistant turn and the scene
 * becomes real `scene/set` events. These tests pin what it refuses, because
 * every one of those refusals is what keeps a malformed opening out of a log.
 */

import { describe, expect, it } from 'vitest'
import { parseOpening } from '../src/parse-opening.ts'

const SUBJECT = { characterName: 'Mira', userName: 'Ren' }
const CEILINGS = { maxSceneEntries: 3 }

const entry = (overrides: Record<string, string> = {}) => ({
  id: 'dock',
  type: 'location',
  name: 'The dock',
  description: 'Wet boards, low light.',
  ...overrides,
})

const reply = (body: Record<string, unknown>) => JSON.stringify(body)

describe('parseOpening', () => {
  it('returns the greeting and scene a well-formed reply carries', () => {
    expect(parseOpening(reply({ greeting: 'You are late.', scene: [entry()] }), SUBJECT, CEILINGS))
      .toEqual({
        greeting: 'You are late.',
        scene: [{ id: 'dock', type: 'location', name: 'The dock', description: 'Wet boards, low light.' }],
      })
  })

  it('accepts a reply with no scene at all, which a card-only opening produces', () => {
    expect(parseOpening(reply({ greeting: 'Hello.' }), SUBJECT, CEILINGS).scene).toEqual([])
  })

  it('takes the JSON object out of a fenced reply rather than refusing the habit', () => {
    const fenced = '```json\n' + reply({ greeting: 'Hello.', scene: [] }) + '\n```'
    expect(parseOpening(fenced, SUBJECT, CEILINGS).greeting).toBe('Hello.')
  })

  it('expands {{char}} and {{user}} in every string it returns', () => {
    const parsed = parseOpening(
      reply({ greeting: '{{char}} nods at {{user}}.', scene: [entry({ description: '{{user}} waits.' })] }),
      SUBJECT,
      CEILINGS,
    )
    expect(parsed.greeting).toBe('Mira nods at Ren.')
    expect(parsed.scene[0]?.description).toBe('Ren waits.')
  })

  it('rejects a reply that carries no JSON object', () => {
    expect(() => parseOpening('I cannot do that.', SUBJECT, CEILINGS))
      .toThrow(/roleplay-opening-compose: the model reply contains no JSON object/u)
  })

  it('rejects a reply whose object is not valid JSON', () => {
    expect(() => parseOpening('{ greeting: }', SUBJECT, CEILINGS))
      .toThrow(/roleplay-opening-compose: the model reply is not valid JSON/u)
  })

  it('rejects a reply missing the greeting member', () => {
    expect(() => parseOpening(reply({ scene: [] }), SUBJECT, CEILINGS))
      .toThrow(/does not match the requested JSON/u)
  })

  it('rejects a blank greeting, which would speak an empty turn', () => {
    expect(() => parseOpening(reply({ greeting: '   ' }), SUBJECT, CEILINGS))
      .toThrow(/roleplay-opening-compose: the model returned an empty greeting/u)
  })

  it('rejects a scene longer than the ceiling, naming both numbers', () => {
    const scene = [entry({ id: 'a' }), entry({ id: 'b' }), entry({ id: 'c' }), entry({ id: 'd' })]
    expect(() => parseOpening(reply({ greeting: 'Hi.', scene }), SUBJECT, CEILINGS))
      .toThrow(/maxSceneEntries is 3 but the model returned 4 scene entries/u)
  })

  it('rejects two entries sharing an id, which scene_set could never address separately', () => {
    const scene = [entry(), entry({ name: 'The other dock' })]
    expect(() => parseOpening(reply({ greeting: 'Hi.', scene }), SUBJECT, CEILINGS))
      .toThrow(/two scene entries with the id 'dock'/u)
  })

  it('rejects an entry with no id', () => {
    expect(() => parseOpening(reply({ greeting: 'Hi.', scene: [entry({ id: '  ' })] }), SUBJECT, CEILINGS))
      .toThrow(/scene entry 1 carries no `id`/u)
  })

  it('rejects an entry with an empty field, naming the entry and the field', () => {
    expect(() => parseOpening(reply({ greeting: 'Hi.', scene: [entry({ name: '' })] }), SUBJECT, CEILINGS))
      .toThrow(/scene entry 'dock' carries an empty `name`/u)
  })

  it('rejects a surviving macro group in the greeting', () => {
    expect(() => parseOpening(reply({ greeting: 'Hello {{captain}}.' }), SUBJECT, CEILINGS))
      .toThrow(/the composed `greeting` carries an unresolvable "\{\{" group/u)
  })

  it('rejects a surviving macro group in a scene entry, naming which entry and field', () => {
    const scene = [entry({ description: 'Near {{harbour}}.' })]
    expect(() => parseOpening(reply({ greeting: 'Hi.', scene }), SUBJECT, CEILINGS))
      .toThrow(/the composed `scene 'dock' description` carries an unresolvable "\{\{" group/u)
  })
})
