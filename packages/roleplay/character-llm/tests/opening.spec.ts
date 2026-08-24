/**
 * The compose Remote's contract: it logs the request it is about to dispatch,
 * dispatches exactly that, and leaves every durable surface untouched on every
 * path. What a person accepts is recorded by the selection service, so a
 * failure here must cost nothing but the call.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { createAssistantMessage } from '@deepseek-ai/dsh-llm'
import { CharacterId, MemoryId } from '@deepseek-ai/dsh-roleplay-character'
import type { Session } from '@deepseek-ai/dsh-session'
import { Config, OPENING_COMPOSE_TIMEOUT_CODE } from '../src/opening.ts'
import { cardInput, MODEL, PROVIDER, setupCompose } from './helpers.ts'
import type { ComposeHarness } from './helpers.ts'

let harness: ComposeHarness | undefined

afterEach(async () => {
  await harness?.dispose()
  harness = undefined
})

/** A harness whose library holds the fixture card. */
async function bench(config: Parameters<typeof setupCompose>[0] = {}): Promise<ComposeHarness> {
  harness = await setupCompose(config)
  await harness.ctx.characterLibrary.putCharacter(cardInput())
  return harness
}

const OPENING = JSON.stringify({
  greeting: 'You came back.',
  scene: [{ id: 'dock', type: 'location', name: 'The dock', description: 'Rain on the boards.' }],
})

/** The text of the one message the last dispatch sent. */
function sentText(b: ComposeHarness): string {
  const content = b.adapter.dispatches.at(-1)?.options.messages.at(-1)?.content ?? []
  return content.map(block => block.type === 'text' ? block.text : '').join('')
}

/** Every `roleplay/opening-request` this session logged. */
function requests(session: Session): unknown[] {
  return session.events.filter(event => event.type === 'roleplay/opening-request')
}

/** Open one turn, so the session counts as under way. */
function startTurn(session: Session): void {
  session.append('turn/start', { turn: 1 })
  session.append('step/start', { turn: 1, step: 1 })
  session.append('assistant/message', {
    turn: 1,
    step: 1,
    message: createAssistantMessage({
      content: [{ type: 'text', text: 'Already talking.' }],
      source: { provider: 'stub', model: 'stub' },
    }),
  }, { surfaceOp: 'append', sourceEventSeqs: [] })
  session.append('step/end', { turn: 1, step: 1 })
  session.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
}

describe('Config', () => {
  it('rejects a row naming a model with no provider to reach it on', () => {
    expect(Config.safeParse({
      model: MODEL, maxOutputTokens: 1, timeoutMs: 1, maxSceneEntries: 1, maxInstructionChars: 1,
    }).success).toBe(false)
  })

  it('rejects a row naming a provider with no model', () => {
    expect(Config.safeParse({
      provider: PROVIDER, maxOutputTokens: 1, timeoutMs: 1, maxSceneEntries: 1, maxInstructionChars: 1,
    }).success).toBe(false)
  })

  it('rejects an empty-string pair, which a cordis.yml env fallback can produce', () => {
    expect(Config.safeParse({
      provider: '', model: '', maxOutputTokens: 1, timeoutMs: 1, maxSceneEntries: 1, maxInstructionChars: 1,
    }).success).toBe(false)
  })

  it('accepts a row that pins no route, which resolves one at call time', () => {
    expect(Config.safeParse({
      maxOutputTokens: 1, timeoutMs: 1, maxSceneEntries: 1, maxInstructionChars: 1,
    }).success).toBe(true)
  })

  it('accepts a row that sets no output cap', () => {
    expect(Config.safeParse({
      provider: PROVIDER, model: MODEL, timeoutMs: 1, maxSceneEntries: 1, maxInstructionChars: 1,
    }).success).toBe(true)
  })

  it('accepts a fully stated row', () => {
    expect(Config.safeParse({
      provider: PROVIDER, model: MODEL, maxOutputTokens: 1, timeoutMs: 1, maxSceneEntries: 1, maxInstructionChars: 1,
    }).success).toBe(true)
  })
})

describe('compose output cap', () => {
  it('sends no cap at all when the row configures none, leaving the provider ceiling', async () => {
    const b = await bench({ maxOutputTokens: undefined })
    b.adapter.reply = OPENING
    const session = b.session('blank')

    await b.ctx.characterOpeningCompose.compose(session, 'mira')

    // Absent, not zero and not a sentinel: a provider reads a missing maxTokens
    // as its own ceiling, which is the whole point of leaving the row unset.
    expect(b.adapter.dispatches[0]?.options).not.toHaveProperty('maxTokens')
    expect(requests(session)).toHaveLength(1)
    expect((requests(session)[0] as { data: object }).data).not.toHaveProperty('maxTokens')
  })

  it('still sends and logs the cap a row does configure', async () => {
    const b = await bench({ maxOutputTokens: 512 })
    b.adapter.reply = OPENING
    const session = b.session('blank')

    await b.ctx.characterOpeningCompose.compose(session, 'mira')

    expect(b.adapter.dispatches[0]?.options.maxTokens).toBe(512)
    expect((requests(session)[0] as { data: { maxTokens?: number } }).data.maxTokens).toBe(512)
  })
})

describe('compose route', () => {
  it('runs on the deployment default when the row pins nothing', async () => {
    // The reported failure: the row shipped a hardcoded provider, and a
    // deployment with no adapter registered for it had a dead feature. The
    // session an opening is composed on has routed nothing, so the default is
    // the only arm that can answer.
    harness = await setupCompose(
      { provider: undefined, model: undefined },
      { provider: PROVIDER, model: 'house-model' },
    )
    await harness.ctx.characterLibrary.putCharacter(cardInput())
    harness.adapter.reply = OPENING
    const session = harness.session('blank')

    const opening = await harness.ctx.characterOpeningCompose.compose(session, 'mira')

    expect(harness.adapter.dispatches[0]?.options.model).toBe('house-model')
    expect(opening.origin).toEqual({ kind: 'composed', provider: PROVIDER, model: 'house-model' })
  })

  it('fails naming the row and the default when neither is available', async () => {
    harness = await setupCompose({ provider: undefined, model: undefined })
    await harness.ctx.characterLibrary.putCharacter(cardInput())
    await expect(harness.ctx.characterOpeningCompose.compose(harness.session('blank'), 'mira'))
      .rejects.toThrow(/configure a default model for this deployment/u)
    expect(harness.adapter.dispatches).toHaveLength(0)
  })

  it('still prefers a pinned row over the deployment default', async () => {
    harness = await setupCompose({}, { provider: PROVIDER, model: 'house-model' })
    await harness.ctx.characterLibrary.putCharacter(cardInput())
    harness.adapter.reply = OPENING
    await harness.ctx.characterOpeningCompose.compose(harness.session('blank'), 'mira')
    expect(harness.adapter.dispatches[0]?.options.model).toBe(MODEL)
  })
})

describe('compose', () => {
  it('returns the opening the model composed, stamped with its character and route', async () => {
    const b = await bench()
    b.adapter.reply = OPENING
    await expect(b.ctx.characterOpeningCompose.compose(b.session('s1'), 'mira')).resolves.toEqual({
      characterId: CharacterId('mira'),
      greeting: 'You came back.',
      scene: [{ id: 'dock', type: 'location', name: 'The dock', description: 'Rain on the boards.' }],
      origin: { kind: 'composed', provider: PROVIDER, model: MODEL },
    })
  })

  it('refuses once the session holds a turn, before spending a model call', async () => {
    const b = await bench()
    const session = b.session('s1')
    startTurn(session)
    await expect(b.ctx.characterOpeningCompose.compose(session, 'mira'))
      .rejects.toThrow(/roleplay-opening-compose: this session is already under way/u)
    expect(b.adapter.dispatches).toHaveLength(0)
    expect(requests(session)).toHaveLength(0)
  })

  it('rejects a character the library does not hold, before any model call', async () => {
    const b = await bench()
    await expect(b.ctx.characterOpeningCompose.compose(b.session('s1'), 'nobody'))
      .rejects.toThrow(/roleplay-opening-compose: no character card 'nobody' in the library/u)
    expect(b.adapter.dispatches).toHaveLength(0)
  })

  it('rejects an instruction over the ceiling, naming it, before any model call', async () => {
    const b = await bench({ maxInstructionChars: 10 })
    await expect(b.ctx.characterOpeningCompose.compose(b.session('s1'), 'mira', 'x'.repeat(11)))
      .rejects.toThrow(/maxInstructionChars is 10 but the instruction is 11 characters/u)
    expect(b.adapter.dispatches).toHaveLength(0)
  })

  it('logs the request before dispatching, and logs exactly what it sent', async () => {
    const b = await bench()
    b.adapter.reply = OPENING
    const session = b.session('s1')
    await b.ctx.characterOpeningCompose.compose(session, 'mira')
    const logged = requests(session)
    expect(logged).toHaveLength(1)
    expect(logged[0]).toMatchObject({
      data: {
        characterId: 'mira',
        route: { provider: PROVIDER, model: MODEL },
        maxTokens: 2048,
        messages: b.adapter.dispatches[0]?.options.messages,
      },
    })
  })

  it('logs the request even when the dispatch then fails, so it stays reconstructable', async () => {
    const b = await bench()
    b.adapter.finish = { type: 'finish', reason: { kind: 'max-tokens' } }
    const session = b.session('s1')
    await expect(b.ctx.characterOpeningCompose.compose(session, 'mira')).rejects.toThrow()
    expect(requests(session)).toHaveLength(1)
  })

  it('writes nothing else to the log on success', async () => {
    const b = await bench()
    b.adapter.reply = OPENING
    const session = b.session('s1')
    await b.ctx.characterOpeningCompose.compose(session, 'mira')
    expect(session.events.map(event => event.type)).toEqual(['roleplay/opening-request'])
  })

  it('writes nothing to the library on success', async () => {
    const b = await bench()
    b.adapter.reply = OPENING
    await b.ctx.characterOpeningCompose.compose(b.session('s1'), 'mira')
    expect(b.ctx.characterLibrary.peekMemories(CharacterId('mira'))).toEqual([])
  })

  it('sends the rendered card and the directive as one user message with no system prompt', async () => {
    const b = await bench()
    b.adapter.reply = OPENING
    await b.ctx.characterOpeningCompose.compose(b.session('s1'), 'mira')
    const options = b.adapter.dispatches[0]?.options
    expect(options?.messages).toHaveLength(1)
    expect(options?.system).toBeUndefined()
    expect(options?.purpose).toBe('roleplay-opening-compose')
    expect(sentText(b)).toContain('A harbour navigator.')
    expect(sentText(b)).toContain('You are composing the opening of a new roleplay session')
  })

  it('tells the model to leave the card\'s character and the person out of the scene', async () => {
    const b = await bench()
    b.adapter.reply = OPENING
    await b.ctx.characterOpeningCompose.compose(b.session('s1'), 'mira')

    // A `character` entry for the card duplicates the description the model
    // was just given, and the scene is then edited independently of the card,
    // so the two records drift. One for the person playing is state about a
    // character the model is told everywhere else never to author.
    const sent = sentText(b)
    expect(sent).toContain('Do not write a `character` entry for the character described above, or for the person playing.')
    expect(sent).toContain('Use `character` only for someone else the opening actually places in the scene.')
    // Not a blanket ban on describing them: what a character wears or feels is
    // exactly the standing state the scene exists to carry.
    expect(sent).toContain('Other types may still describe the character above')
  })

  it('composes from the card alone when the character remembers nothing', async () => {
    const b = await bench()
    b.adapter.reply = OPENING
    await b.ctx.characterOpeningCompose.compose(b.session('s1'), 'mira')
    expect(sentText(b)).not.toContain('What this character remembers')
  })

  it('sends what the character remembers, and never a card-edit audit record', async () => {
    const b = await bench()
    b.adapter.reply = OPENING
    await b.ctx.characterLibrary.putMemory({
      id: MemoryId('m1'),
      characterId: CharacterId('mira'),
      kind: 'summary',
      title: 'The lantern',
      content: 'She lent it and it was never returned.',
    })
    await b.ctx.characterLibrary.putMemory({
      id: MemoryId('m2'),
      characterId: CharacterId('mira'),
      kind: 'card-edit',
      field: 'personality',
      before: 'Terse, dry.',
      after: 'Terse, dry, wary.',
    })
    await b.ctx.characterOpeningCompose.compose(b.session('s1'), 'mira')
    expect(sentText(b)).toContain('The lantern')
    expect(sentText(b)).not.toContain('Terse, dry, wary.')
  })

  it('sends the person\'s instruction under its own heading when they typed one', async () => {
    const b = await bench()
    b.adapter.reply = OPENING
    await b.ctx.characterOpeningCompose.compose(b.session('s1'), 'mira', 'a week later, she is angry')
    expect(sentText(b)).toContain('How the person starting this session wants it to open:')
    expect(sentText(b)).toContain('a week later, she is angry')
  })

  it('sends no instruction section when the person typed only whitespace', async () => {
    const b = await bench()
    b.adapter.reply = OPENING
    await b.ctx.characterOpeningCompose.compose(b.session('s1'), 'mira', '   ')
    expect(sentText(b)).not.toContain('How the person starting this session wants it to open:')
  })

  it('surfaces this service\'s own timeout code, not the extraction one', async () => {
    const b = await bench()
    b.adapter.finish = {
      type: 'finish',
      reason: { kind: 'aborted', failure: { code: OPENING_COMPOSE_TIMEOUT_CODE, message: 'timed out' } },
    }
    await expect(b.ctx.characterOpeningCompose.compose(b.session('s1'), 'mira'))
      .rejects.toMatchObject({ code: 'ROLEPLAY_OPENING_COMPOSE_TIMEOUT' })
  })

  it('names the opening-compose operation when the reply does not validate', async () => {
    const b = await bench()
    b.adapter.reply = 'no json here'
    await expect(b.ctx.characterOpeningCompose.compose(b.session('s1'), 'mira'))
      .rejects.toThrow(/^roleplay-opening-compose:/u)
  })

  it('never names the extraction operation in a compose failure', async () => {
    const b = await bench()
    b.adapter.finish = { type: 'finish', reason: { kind: 'tool-calls' } }
    await expect(b.ctx.characterOpeningCompose.compose(b.session('s1'), 'mira'))
      .rejects.not.toThrow(/roleplay-memory-extract/u)
  })
})
