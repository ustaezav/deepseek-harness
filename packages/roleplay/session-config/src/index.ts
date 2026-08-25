/**
 * The per-session roleplay selection: which card a session plays, which
 * lorebooks it carries, and whether the generic roleplay ruleset is this
 * session's whole system prompt. The selection is model-visible, so it lives
 * in the session log — one `roleplay/config` event per change, folded
 * last-wins — and this service is the only writer.
 *
 * Consumers read the fold rather than this service: `dsh-roleplay-prompt`
 * turns the ruleset into the agent's prompt section, and this package
 * installs the selected skills into the agent's own registry layer.
 * @module @deepseek-ai/dsh-roleplay-session-config
 */

import { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import type { ZodType } from 'zod'
import {
  CharacterId,
  LorebookId,
  expandCardMacros,
  renderCardContext,
} from '@deepseek-ai/dsh-roleplay-character'
import type { CharacterCard, InjectableMemory, SessionOpening } from '@deepseek-ai/dsh-roleplay-character'
import { createAssistantMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import { foldScene, renderSceneContext, reseedEvents, seedEvents } from '@deepseek-ai/dsh-roleplay-scene'
import type { RoleplaySceneSource, SceneEntry } from '@deepseek-ai/dsh-roleplay-scene'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import { greetingPosition, greetingTurn } from './greeting.ts'
import type { GreetingTurn } from './greeting.ts'
// Type-only: resolves ctx.sessionProjections for the optional unit child.
import type {} from '@deepseek-ai/dsh-session-projection'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { RoleplayConfig } from './types.ts'

// The `roleplay/config` and `roleplayConfig` declarations live in src/types.ts
// (their one home); this re-export projects the type face onto the package
// root AND keeps the module edge in the emitted index.d.ts, so aggregate
// programs consuming the declarations still receive both merges.
export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    roleplayConfig: RoleplaySessionConfigService
  }
}

/**
 * Provenance of the character description one selection logs into the
 * conversation.
 *
 * `instructions` rather than a kind of its own: the block tells the model who
 * to be for the rest of the session, which is the form a consumer already
 * knows how to present, so the transcript renders it without a client change.
 */
export interface RoleplayCharacterSource {
  readonly kind: 'roleplay-character'
  /** The presentation form; see the interface doc for why it is this one. */
  readonly form: 'instructions'
  /** The card this block describes, so a consumer can name it without parsing the prose. */
  readonly characterId: string
  /** Marks a block that supersedes an earlier character, rather than this session's first. */
  readonly replaces?: true
}

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'roleplay-character': RoleplayCharacterSource
  }
}

/**
 * Wire payload schema of the `roleplayConfig` projection. Zod infers the
 * branded id fields structurally, so it cannot name the public interface even
 * though every value it accepts is one.
 */
const roleplayConfigSchema = z.object({
  characterId: z.union([z.string().min(1), z.null()]),
  lorebookIds: z.array(z.string().min(1)),
  rulesetEnabled: z.boolean(),
  rulesetOverride: z.union([z.string(), z.null()]),
}) as unknown as ZodType<RoleplayConfig>

const roleplayConfigProjectionSchema: ZodType<RoleplayConfig | null> =
  z.union([roleplayConfigSchema, z.null()])

/**
 * The selection a session's log records, or `null` when it has never made
 * one. Whole-value events, so the fold is the last payload and nothing merges.
 *
 * The surviving value is parsed before it is returned, so a record written
 * under an earlier field set is rejected here rather than reaching a caller as
 * an object whose declared type lies about it. Only that one value is parsed —
 * the fold runs once per step, so the cost belongs on the payload that escapes
 * it and not on every event walked past.
 * @param events - the session's committed events, in log order.
 * @returns the latest selection, or `null`.
 * @throws ZodError when the surviving record does not match the current fields.
 */
export function foldRoleplayConfig(events: readonly SessionEvent[]): RoleplayConfig | null {
  let config: RoleplayConfig | null = null
  for (const event of events) {
    if (event.type === 'roleplay/config') config = event.data
  }
  return config === null ? null : roleplayConfigSchema.parse(config)
}

/**
 * How many earlier selections in this log named a character. The
 * first-selection test the opening-scene seeder runs reads this rather than a
 * flag in memory, so a process restart between two selections reaches the
 * same answer.
 * @param events - the session's committed events, in log order.
 * @returns the count of `roleplay/config` events carrying a character id.
 */
function countCardSelections(events: readonly SessionEvent[]): number {
  let count = 0
  for (const event of events) {
    if (event.type === 'roleplay/config' && event.data.characterId !== null) count++
  }
  return count
}

/**
 * Copy one selection into a record this package owns, so a caller's array
 * cannot be mutated into the log after the fact.
 * @param config - the caller's selection.
 * @returns an equal selection built from this package's own arrays.
 */
function detach(config: RoleplayConfig): RoleplayConfig {
  return {
    characterId: config.characterId,
    lorebookIds: [...config.lorebookIds],
    rulesetEnabled: config.rulesetEnabled,
    rulesetOverride: config.rulesetOverride,
  }
}

/**
 * Reject a list that names the same thing twice. A duplicate is never
 * meaningful here and silently collapsing it would make the stored selection
 * differ from the one the caller sent.
 * @param values - the list to check.
 * @param label - the field name, used in the failure message.
 */
function rejectDuplicates(values: readonly string[], label: string): void {
  const seen = new Set<string>()
  for (const value of values) {
    if (seen.has(value)) {
      throw new TypeError(`roleplay config: duplicate ${label} ${JSON.stringify(value)}`)
    }
    seen.add(value)
  }
}

/**
 * Reject a ruleset a prompt assembly could not render.
 *
 * The ruleset is the session's whole system prompt, and the prompt registry
 * interpolates `{{name}}` groups strictly, throwing on any name outside the
 * registered variables. A `{{` recorded here would therefore fail EVERY later
 * request of the session rather than one assembly, so the failure belongs at
 * the write a person can still change.
 *
 * The text is rejected rather than macro-expanded: the ruleset is generic and
 * outlives any one card selection, so expanding `{{char}}` at write time would
 * freeze a character name into a prompt that stays after the session plays a
 * different card.
 * @param value - the caller's ruleset text, or `null` for the built-in default.
 */
function rejectRulesetBraces(value: string | null): void {
  if (value === null || !value.includes('{{')) return
  const group = /\{\{[^}]*\}?\}?/.exec(value)?.[0] ?? '{{'
  throw new TypeError(
    'roleplay config: `rulesetOverride` carries an unresolvable "{{" group '
    + `(${JSON.stringify(group)}); the ruleset is this session's whole system prompt and `
    + 'the prompt registry rejects an unknown variable, so write plain prose',
  )
}

/** Plugin config: how this composition addresses the person playing. */
export interface Config {
  /**
   * The display name card text's `{{user}}` macro stands for. Deployment-varying:
   * a personal deployment writes its own name, a shared one writes a neutral
   * label, and the choice is visible in every card that addresses the user.
   *
   * It lives here rather than on the prompt row because the selection service
   * also writes card text into the log (the seeded greeting), and the two
   * surfaces must address the same person by the same name.
   */
  userName: string
  /**
   * Ceiling on how many memories one character block may carry. Breaching it
   * fails the whole selection rather than trimming to fit: dropping memories
   * silently would leave the model missing part of who the character is with
   * nothing in the transcript to explain it, while a raised ceiling or a
   * deleted memory is something a person can act on in the library page.
   */
  maxInjectedMemories: number
  /**
   * Ceiling on total characters of rendered memory text one character block
   * may carry. Characters, not tokens — the same imprecision the scene path's
   * ceilings carry, recorded rather than fixed here.
   */
  maxInjectedChars: number
}

/** Runtime schema for the selection row. */
export const Config: ZodType<Config> = z.object({
  userName: z.string(),
  maxInjectedMemories: z.number().int().min(1),
  maxInjectedChars: z.number().int().min(1),
})

/**
 * The per-session roleplay selection service. It owns the `roleplay/config`
 * append path, the `roleplayConfig` projection, the greeting a first card
 * selection speaks, and the installation of the selected skills into each
 * agent's own registry layer.
 */
export class RoleplaySessionConfigService extends TypertRemoteService {
  static inject = ['characterLibrary']

  /** The display name `{{user}}` stands for in every card text this deployment renders. */
  readonly userName: string

  /** Ceiling on memories one character block may carry; see {@link Config.maxInjectedMemories}. */
  readonly maxInjectedMemories: number

  /** Ceiling on rendered memory characters one character block may carry; see {@link Config.maxInjectedChars}. */
  readonly maxInjectedChars: number

  /**
   * @param ctx - Host context carrying the character library.
   * @param config - the row's user-facing naming policy.
   */
  constructor(ctx: Context, config: Config) {
    super(ctx, 'roleplayConfig')
    this.userName = config.userName
    this.maxInjectedMemories = config.maxInjectedMemories
    this.maxInjectedChars = config.maxInjectedChars
    // The unit child activates only when a projection registry is composed
    // (headless assemblies without the seam stay unaffected). Standing-state
    // fold: the latest whole selection, never cleared by a new turn, because a
    // selection outlives the turn that made it.
    ctx.inject(['sessionProjections'], (projectionCtx) => {
      projectionCtx.sessionProjections.register<'roleplayConfig', RoleplayConfig | null>({
        key: 'roleplayConfig',
        stateSchema: roleplayConfigProjectionSchema,
        init: () => null,
        apply: (state, event) => event.type === 'roleplay/config' ? event.data : state,
        wire: { viewSchema: roleplayConfigProjectionSchema, view: state => state },
        // The version gate is the registry's incompatibility signal: a
        // checkpoint row written under a different field set must fail there,
        // not reach `schema.parse` and throw uncaught. Any required-field
        // change to `RoleplayConfig` moves this number.
        stateVersion: 1,
      })
    })
  }

  /**
   * Read one session's current selection.
   * @param session - the live session, resolved from the caller's session id.
   * @returns the selection, or `null` when the session has never made one.
   */
  @Remote('get')
  get(session: Session): RoleplayConfig | null {
    return foldRoleplayConfig(session.events)
  }

  /**
   * Replace one session's whole selection. Referenced cards and lorebooks
   * must exist in the library now: a selection naming a record nobody can
   * resolve would replay into a session with no persona and no explanation.
   *
   * The change takes effect on the session's next request — the persona
   * consumer re-resolves on this event, and the skill layer is read at each
   * step boundary.
   *
   * An opening may be supplied for a selection that changes the character. It
   * replaces the card's `first_mes` and `initialScene` outright rather than
   * merging with either, and it is consumed here rather than stored: a
   * selection is standing state and an opening happens once. Supplying one for
   * a selection that cannot open anything is rejected rather than ignored, so
   * a greeting a person waited for is never silently discarded.
   * @param session - the live session, resolved from the caller's session id.
   * @param config - the whole replacement selection.
   * @param opening - the opening to record instead of the card's own, when the person chose one.
   * @returns the selection exactly as recorded.
   */
  @Remote('set')
  set(session: Session, config: RoleplayConfig, opening?: SessionOpening): RoleplayConfig {
    return this.commit(session, config, opening)
  }

  /**
   * The memory-injection ceilings this deployment configured.
   *
   * The FIRST Remote in this repository to read a plugin `Config` field out to
   * the browser, and it is a decision rather than a precedent to cite: the
   * lorebook path has identically shaped ceilings with no browser readout, and
   * `get` returns session-scoped selection data, not plugin config.
   *
   * It exists because breaching a ceiling fails the WHOLE selection rather than
   * trimming to fit, and a hard failure is only defensible if the person could
   * see it coming. The alternative — relying on the failure message alone — is
   * reactive: the number is learned by hitting the wall. The library page shows
   * a character's count against these values instead of hardcoding numbers that
   * live in `cordis.yml`, which would be the hardcoded-tunable failure wearing
   * a different costume.
   * @returns both configured ceilings.
   */
  @Remote('memoryCeilings')
  memoryCeilings(): { maxInjectedMemories: number; maxInjectedChars: number } {
    return {
      maxInjectedMemories: this.maxInjectedMemories,
      maxInjectedChars: this.maxInjectedChars,
    }
  }

  /**
   * The opening scene the session's selected card carries.
   *
   * Read-only, and the preview side of {@link RoleplaySessionConfigService.reseedScene}:
   * a surface offering to re-seed compares these entries against the live
   * scene to say what re-seeding would overwrite, before asking for it.
   * @param session - the live session, resolved from the caller's session id.
   * @returns the card's opening entries in card order; empty when no card is selected.
   */
  @Remote('openingScene')
  openingScene(session: Session): SceneEntry[] {
    const config = foldRoleplayConfig(session.events)
    if (config === null || config.characterId === null) return []
    return this.requireCard(CharacterId(config.characterId)).initialScene
  }

  /**
   * Write the selected card's opening scene again, over whatever the scene
   * currently holds.
   *
   * The automatic seeding on a first selection is deliberately
   * non-destructive, so this is the only way back to a card's opening state
   * once a session has a scene. It replaces an entry the card names and
   * leaves every other entry standing; the caller is responsible for saying
   * what that overwrites before asking for it.
   * @param session - the live session, resolved from the caller's session id.
   * @returns the entries written, in card order.
   */
  @Remote('reseedScene')
  reseedScene(session: Session): SceneEntry[] {
    const config = foldRoleplayConfig(session.events)
    if (config === null || config.characterId === null) {
      throw new TypeError('roleplay config: this session plays no character card, so there is no opening scene to seed')
    }
    const card = this.requireCard(CharacterId(config.characterId))
    const written = reseedEvents(renderedScene(card, this.userName))
    for (const data of written) session.append('scene/set', data)
    // A fresh block, because re-seeding overwrites entries the standing one
    // described: leaving it unanswered would let the model keep playing a
    // scene the log no longer holds.
    appendSceneContext(session, foldScene(session.events), true)
    return written.map(data => data.entry)
  }

  /**
   * The one append path for `roleplay/config`. Validation and the append stay
   * together here so every writer — this service's Remote today, a card's
   * opening-scene seeder later — records the same validated selection.
   *
   * Every expression that can throw runs BEFORE the first append, and nothing
   * after it can fail. `Session.append` is synchronous and irreversible and
   * this method has no transaction, so a throw between two appends would leave
   * a durable selection naming a character with no scene and no greeting —
   * and `countCardSelections` would then read 1, making `greetingTurn` return
   * `null` for the rest of that session's life. The session could never speak
   * an opening line again, even after the card was fixed.
   * @param session - the session the selection belongs to.
   * @param config - the caller's whole selection.
   * @param supplied - the opening to record instead of the card's own, when one was chosen.
   * @returns the selection exactly as recorded.
   * @throws TypeError when a supplied opening names another character, or when
   * this selection cannot open anything for it to be recorded on.
   */
  private commit(session: Session, config: RoleplayConfig, supplied?: SessionOpening): RoleplayConfig {
    const recorded = detach(config)
    if (recorded.characterId !== null
      && this.ctx.characterLibrary.peekCharacter(CharacterId(recorded.characterId)) === null) {
      throw new TypeError(`roleplay config: no character card '${recorded.characterId}' in the library`)
    }
    rejectDuplicates(recorded.lorebookIds, 'lorebook')
    for (const id of recorded.lorebookIds) {
      if (this.ctx.characterLibrary.peekLorebook(LorebookId(id)) === null) {
        throw new TypeError(`roleplay config: no lorebook '${id}' in the library`)
      }
    }
    rejectRulesetBraces(recorded.rulesetOverride)
    // Read before the append: the seeder's first-selection test must not
    // count the selection being made right now, and the greeting opens a
    // conversation, so it must see the log without this selection in it.
    const priorCardSelections = countCardSelections(session.events)
    const foldedScene = foldScene(session.events)
    const priorEvents = [...session.events]
    const playing = foldRoleplayConfig(priorEvents)?.characterId ?? null
    // Only a change of character opens anything. A selection that keeps the
    // same card and moves a lorebook or the ruleset injects no blocks: the
    // standing pair still describes this session truthfully, and re-appending
    // it would spend context telling the model that a character and a scene
    // were replaced when neither was.
    const opens = recorded.characterId !== null && recorded.characterId !== playing
    if (supplied !== undefined) rejectUnrecordableOpening(supplied, recorded, opens, priorEvents, priorCardSelections)
    const opening = opens
      // `opens` proves the id is not null.
      // oxlint-disable-next-line typescript/no-non-null-assertion
      ? this.prepareOpening(CharacterId(recorded.characterId!), foldedScene, priorEvents, priorCardSelections, supplied)
      : null
    session.append('roleplay/config', recorded)
    if (opening !== null) {
      for (const data of opening.scene) session.append('scene/set', data)
      appendCardContext(session, opening.card, opening.memories, this.userName, priorCardSelections > 0)
      appendSceneContext(session, foldScene(session.events), false)
      if (opening.greeting !== null) speakGreeting(session, opening.greeting, opening.provenance)
    }
    return recorded
  }

  /**
   * Everything a card selection writes after the selection itself, computed
   * while a throw is still free of consequence.
   * @param id - the selected card's identity.
   * @param foldedScene - the scene as it stands before this selection.
   * @param priorEvents - the log as it stands before this selection.
   * @param priorCardSelections - how many earlier selections named a character.
   * @returns the resolved card, the scene events to seed, and the greeting to
   * speak, if any.
   */
  private prepareOpening(
    id: CharacterId,
    foldedScene: SceneEntry[],
    priorEvents: readonly SessionEvent[],
    priorCardSelections: number,
    supplied?: SessionOpening,
  ): {
    card: CharacterCard
    memories: InjectableMemory[]
    scene: ReturnType<typeof seedEvents>
    greeting: GreetingTurn | null
    provenance: GreetingSource
  } {
    const card = this.requireCard(id)
    const entries = supplied === undefined
      ? renderedScene(card, this.userName)
      : suppliedScene(supplied, card, this.userName)
    return {
      card,
      memories: this.injectableMemories(card),
      scene: seedEvents(entries, foldedScene, priorCardSelections),
      greeting: supplied === undefined
        ? greetingTurn(card, priorEvents, priorCardSelections, this.userName)
        : suppliedGreeting(supplied, card, this.userName),
      provenance: supplied === undefined ? CARD_GREETING_SOURCE : greetingSource(supplied.origin),
    }
  }

  /**
   * The memories one card selection renders into its character block: the
   * character's own, minus the audit records, macro-expanded, and within both
   * ceilings.
   *
   * Every failure here is a throw, and every one of them happens inside
   * {@link RoleplaySessionConfigService.prepareOpening} — before the first
   * append — for the reason that method exists.
   *
   * The `{{` check is re-run at injection even though the extraction's apply
   * path already ran it at write: a memory could have been stored before that
   * rule existed or by a future writer, and a session that cannot render its
   * own character block must fail at `set()` rather than at every later
   * assembly.
   * @param card - the selected card, supplying `{{char}}` and the failure's subject.
   * @returns the memories to render, in the library's stable order.
   * @throws TypeError when a memory carries an unresolvable `{{` group.
   * @throws RangeError when either ceiling is breached, naming it and the count.
   */
  private injectableMemories(card: CharacterCard): InjectableMemory[] {
    const injectable = this.ctx.characterLibrary
      .peekMemories(card.id)
      .filter((memory): memory is InjectableMemory => memory.kind !== 'card-edit')
      .map(memory => expandedMemory(memory, card, this.userName))
    if (injectable.length > this.maxInjectedMemories) {
      throw new RangeError(
        `roleplay config: maxInjectedMemories is ${this.maxInjectedMemories} but character card `
        + `'${card.id}' owns ${injectable.length} injectable memories; `
        + 'delete some in the character library to select this card',
      )
    }
    const chars = injectable.reduce(
      (total, memory) => total + memory.title.length + memory.content.length,
      0,
    )
    if (chars > this.maxInjectedChars) {
      throw new RangeError(
        `roleplay config: maxInjectedChars is ${this.maxInjectedChars} but character card `
        + `'${card.id}' owns ${chars} characters of memory text; `
        + 'delete some in the character library to select this card',
      )
    }
    return injectable
  }

  /**
   * The selected card, or a failure naming the id nothing resolves.
   * @param id - the selected card's identity.
   * @returns the stored card.
   */
  private requireCard(id: CharacterId): CharacterCard {
    const card = this.ctx.characterLibrary.peekCharacter(id)
    if (card === null) {
      throw new TypeError(`roleplay config: no character card '${id}' in the library`)
    }
    return card
  }
}

/** Where a spoken greeting's `assistant/message` says its text came from. */
interface GreetingSource {
  /** Provider field of the message's provenance. */
  provider: string
  /** Model field of the message's provenance. */
  model: string
}

/**
 * Refuse a supplied opening this selection could not record.
 *
 * Every case throws rather than dropping the opening, and every one throws
 * before the first append. A dropped opening is worse than a rejected one: the
 * person waited for it, reviewed it, and in the composed case paid a model
 * call for it, and `set()` returning success would leave nothing to explain
 * where it went.
 *
 * The last two cases are the conditions {@link greetingTurn} answers `null`
 * for. They are rejections here and silent returns there, which is why this
 * check is its own function rather than a reuse of that one.
 * @param supplied - the opening the caller handed in.
 * @param recorded - the selection about to be recorded.
 * @param opens - whether this selection changes the character, the only case that opens anything.
 * @param priorEvents - the log as it stands before this selection.
 * @param priorCardSelections - how many earlier selections named a character.
 * @throws TypeError naming the condition that refused it.
 */
function rejectUnrecordableOpening(
  supplied: SessionOpening,
  recorded: RoleplayConfig,
  opens: boolean,
  priorEvents: readonly SessionEvent[],
  priorCardSelections: number,
): void {
  if (String(supplied.characterId) !== String(recorded.characterId)) {
    throw new TypeError(
      `roleplay config: this opening was composed for character '${String(supplied.characterId)}' `
      + `but the selection records '${String(recorded.characterId)}'; `
      + 'compose an opening for the character you are selecting',
    )
  }
  if (!opens) {
    throw new TypeError(
      `roleplay config: this selection keeps character '${String(supplied.characterId)}', and only a `
      + 'change of character opens anything; an opening supplied here could only be discarded',
    )
  }
  if (priorEvents.some(event => event.type === 'turn/start')) {
    throw new TypeError(
      'roleplay config: this session is already under way, and a greeting only ever opens a '
      + 'conversation; start a new session to open one with this greeting',
    )
  }
  if (priorCardSelections > 0) {
    throw new TypeError(
      'roleplay config: this session already selected a character earlier, so a second selection '
      + 'speaks no greeting and seeds no scene; the opening supplied here could only be discarded',
    )
  }
}

/**
 * The provenance a supplied opening's greeting is recorded under.
 *
 * A card or alternate greeting keeps the card constants: an author wrote that
 * line, and the reason {@link GREETING_PROVIDER} gives still holds. A composed
 * greeting names the route that produced it, because the opposite is true of
 * it — a model wrote it, and a replay reading these fields would be misled by
 * a claim that a card author did.
 * @param origin - where the opening's text came from.
 * @returns the provider and model to record on the spoken turn.
 */
function greetingSource(origin: SessionOpening['origin']): GreetingSource {
  return origin.kind === 'composed'
    ? { provider: origin.provider, model: origin.model }
    : CARD_GREETING_SOURCE
}

/**
 * One supplied opening's scene as it should enter the log.
 *
 * Held to exactly the rule a card's own opening scene is held to: macros
 * expanded, any surviving `{{` group rejected. The composed path already
 * checked this at parse, and it is checked again here because the picker lets
 * a person edit an entry and `set` is a Remote any caller can hand a
 * hand-built opening.
 * @param supplied - the opening the caller handed in.
 * @param card - the selected card, supplying `{{char}}`.
 * @param userName - the display name `{{user}}` stands for.
 * @returns the entries, ready to seed.
 * @throws TypeError naming the entry and the field carrying the group.
 */
function suppliedScene(
  supplied: SessionOpening,
  card: CharacterCard,
  userName: string,
): SceneEntry[] {
  return supplied.scene.map((entry) => {
    const rendered = {
      ...entry,
      type: expandCardMacros(entry.type, card.name, userName),
      name: expandCardMacros(entry.name, card.name, userName),
      description: expandCardMacros(entry.description, card.name, userName),
    }
    for (const [field, value] of [
      ['type', rendered.type], ['name', rendered.name], ['description', rendered.description],
    ] as const) {
      if (value.includes('{{')) {
        throw new TypeError(
          `roleplay config: the supplied opening's scene entry '${entry.id}' has a `
          + `\`${field}\` carrying an unresolvable "{{" group (${JSON.stringify(value)}); `
          + 'scene text must be plain prose, the same rule scene_set holds model-written entries to',
        )
      }
    }
    return rendered
  })
}

/**
 * One supplied opening's greeting as the turn that speaks it.
 *
 * The position comes from the same calculation the card path uses; the
 * conditions that would make a card greeting `null` have already been rejected
 * by {@link rejectUnrecordableOpening} before this runs. The `{{` rejection is
 * applied here for the reason {@link suppliedScene} applies it: the greeting is
 * editable in the picker, and a session that cannot render its own opening line
 * must fail at the selection rather than at every later assembly.
 * @param supplied - the opening the caller handed in.
 * @param card - the selected card, supplying `{{char}}`.
 * @param userName - the display name `{{user}}` stands for.
 * @returns the turn to append, or null when the greeting is only whitespace.
 * @throws TypeError when the greeting carries an unresolvable `{{` group.
 */
function suppliedGreeting(
  supplied: SessionOpening,
  card: CharacterCard,
  userName: string,
): GreetingTurn | null {
  const text = expandCardMacros(supplied.greeting, card.name, userName).trim()
  if (text.includes('{{')) {
    throw new TypeError(
      'roleplay config: the supplied opening\'s greeting carries an unresolvable "{{" group '
      + `(${JSON.stringify(text)}); greeting text must be plain prose`,
    )
  }
  return text.length === 0 ? null : { ...greetingPosition(), text }
}

/**
 * One card's opening scene as it should enter the log: card macros expanded,
 * and any `{{` group left over rejected.
 *
 * A card's opening scene is authored text like every other card field, so it
 * carries `{{char}}` and `{{user}}`, and it is written into the log as scene
 * entries a model later reads back. A `{{` that nothing expands is a card
 * asking for something no surface supplies, and `scene_set` rejects the same
 * group in model-written text, so both writers of a scene hold to one
 * vocabulary. The failure belongs here, at the selection that would write it,
 * naming the card a person can still choose differently.
 * @param card - the selected card.
 * @param userName - the display name `{{user}}` stands for.
 * @returns the opening entries, ready to seed.
 */
function renderedScene(card: CharacterCard, userName: string): SceneEntry[] {
  return card.initialScene.map((entry) => {
    const rendered = {
      ...entry,
      type: expandCardMacros(entry.type, card.name, userName),
      name: expandCardMacros(entry.name, card.name, userName),
      description: expandCardMacros(entry.description, card.name, userName),
    }
    for (const [field, value] of [
      ['type', rendered.type], ['name', rendered.name], ['description', rendered.description],
    ] as const) {
      if (value.includes('{{')) {
        throw new TypeError(
          `roleplay config: character card '${card.id}' opening-scene entry '${entry.id}' has a `
          + `\`${field}\` carrying an unresolvable "{{" group (${JSON.stringify(value)}); `
          + 'scene text must be plain prose, the same rule scene_set holds model-written entries to',
        )
      }
    }
    return rendered
  })
}

/**
 * One memory as it should enter the character block: card macros expanded, and
 * any `{{` group left over rejected.
 *
 * A memory is written about a specific character and stored durably, so it
 * takes the route card text takes. A `{{` that nothing expands is text asking
 * for something no surface supplies, and the failure carries the memory id so
 * the person can find and delete the record rather than guess which one broke.
 * @param memory - one stored memory of a kind a character block renders.
 * @param card - the selected card, supplying `{{char}}`.
 * @param userName - the display name `{{user}}` stands for.
 * @returns the memory with its title and content expanded.
 * @throws TypeError naming the memory and the field carrying the group.
 */
function expandedMemory(
  memory: InjectableMemory,
  card: CharacterCard,
  userName: string,
): InjectableMemory {
  const expanded = {
    ...memory,
    title: expandCardMacros(memory.title, card.name, userName),
    content: expandCardMacros(memory.content, card.name, userName),
  }
  for (const [field, value] of [['title', expanded.title], ['content', expanded.content]] as const) {
    if (value.includes('{{')) {
      throw new TypeError(
        `roleplay config: character memory '${memory.id}' has a \`${field}\` carrying an `
        + `unresolvable "{{" group (${JSON.stringify(value)}); memory text must be plain prose, `
        + 'the same rule a card opening scene is held to',
      )
    }
  }
  return expanded
}

/**
 * Append one card's description as a context message in the conversation.
 *
 * The card is a conversation message rather than a prompt section because the
 * prompt of a roleplay session is the generic ruleset: who the model plays is
 * session data, and session data the model can see belongs in the log. It is
 * written once per selection and frozen there, so a later library edit does
 * not rewrite what this session established.
 * @param session - the session the block enters.
 * @param card - the selected card.
 * @param memories - the character's injectable memories, already expanded and
 * checked against both ceilings.
 * @param userName - the display name `{{user}}` stands for in card text.
 * @param replacing - whether an earlier card block already stands in this log.
 */
function appendCardContext(
  session: Session,
  card: CharacterCard,
  memories: readonly InjectableMemory[],
  userName: string,
  replacing: boolean,
): void {
  const source: RoleplayCharacterSource = {
    kind: 'roleplay-character',
    form: 'instructions',
    characterId: String(card.id),
    ...(replacing ? { replaces: true as const } : {}),
  }
  session.append(
    'user/message',
    createUserMessage({
      content: [{ type: 'text', text: renderCardContext(card, memories, userName, replacing) }],
      source,
    }),
    // No `sourceEventSeqs`: the block was authored on a card rather than
    // assembled from events this log holds, and an EMPTY list is reserved for
    // `assistant/message` alone.
    { surfaceOp: 'append' },
  )
}

/**
 * Append the scene as a context message in the conversation.
 *
 * Written once per seeding rather than re-snapshotted whenever the scene
 * changes: an injected context message can never leave the surface again, so
 * republishing per change would grow the history without bound. The model's
 * own `scene_set` and `scene_remove` calls are in the conversation and are
 * what keeps it current; `scene_read` is the recovery when they scroll away.
 * @param session - the session the block enters.
 * @param entries - the scene as it stands after the seeding.
 * @param replacing - whether this writes over a scene an earlier block described.
 */
function appendSceneContext(
  session: Session,
  entries: readonly SceneEntry[],
  replacing: boolean,
): void {
  const source: RoleplaySceneSource = {
    kind: 'roleplay-scene',
    form: 'snapshot',
    ...(replacing ? { replaces: true as const } : {}),
  }
  session.append(
    'user/message',
    createUserMessage({
      content: [{ type: 'text', text: renderSceneContext(entries, replacing) }],
      source,
    }),
    { surfaceOp: 'append' },
  )
}

/**
 * Provenance of a seeded greeting. It names this package rather than a
 * provider route because no provider produced the text — the card author did —
 * and a replay reading these fields must not mistake it for model output it
 * can re-request.
 */
const GREETING_PROVIDER = 'roleplay'

/** Model field of a seeded greeting's provenance; see {@link GREETING_PROVIDER}. */
const GREETING_MODEL = 'character-card'

/** The provenance every card-authored greeting is recorded under. */
const CARD_GREETING_SOURCE: GreetingSource = { provider: GREETING_PROVIDER, model: GREETING_MODEL }

/**
 * Append one card greeting as a turn of its own.
 *
 * The greeting is a real assistant message rather than a client-side flourish
 * because the model must see it as something it already said: the reply to
 * the user's first line continues an exchange that has an opening in it. The
 * turn is spelled out in full — the session invariants require an
 * assistant message to sit inside an open step inside an open turn.
 *
 * The provenance is the caller's because it is not always the same claim. A
 * card-authored greeting names this package rather than a provider, because no
 * provider produced it; a composed greeting names the route that did, because
 * one did, and recording it as card text would be a false claim in the log.
 * @param session - the session the greeting opens.
 * @param greeting - the turn position and the text to speak.
 * @param source - what the recorded message says wrote the text.
 */
function speakGreeting(session: Session, greeting: GreetingTurn, source: GreetingSource): void {
  const { turn, step, text } = greeting
  session.append('turn/start', { turn })
  session.append('step/start', { turn, step })
  session.append(
    'assistant/message',
    {
      turn,
      step,
      message: createAssistantMessage({
        content: [{ type: 'text', text }],
        source,
      }),
    },
    // No source events: the greeting was authored on a card or composed in one
    // auxiliary call, not assembled from chunks this log holds.
    { surfaceOp: 'append', sourceEventSeqs: [] },
  )
  session.append('step/end', { turn, step })
  session.append('turn/end', { turn, reason: { kind: 'completed' } })
}

export default RoleplaySessionConfigService
