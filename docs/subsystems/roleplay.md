# Roleplay

English | [中文](roleplay.zh.md)

The roleplay subsystem lets a person store the characters a model plays, choose one per session, keep that choice replayable, and let the model track the scene it plays in. Five packages carry it: [`@deepseek-ai/dsh-roleplay-character`](../../packages/roleplay/character) owns the durable library, [`@deepseek-ai/dsh-roleplay-character-sillytavern`](../../packages/roleplay/character-sillytavern) reads and writes the community's interchange formats, [`@deepseek-ai/dsh-roleplay-session-config`](../../packages/roleplay/session-config) owns one session's selection, and [`@deepseek-ai/dsh-roleplay-prompt`](../../packages/roleplay/prompt) turns the selected card into that agent's system prompt. [`@deepseek-ai/dsh-roleplay-scene`](../../packages/roleplay/scene) holds the scene state a running roleplay accumulates, and the tools that write it.

Sources: [`packages/roleplay/character/src/types.ts`](../../packages/roleplay/character/src/types.ts), [`packages/roleplay/session-config/src/types.ts`](../../packages/roleplay/session-config/src/types.ts), [`packages/roleplay/scene/src/types.ts`](../../packages/roleplay/scene/src/types.ts)

## Where each piece of data lives

The subsystem splits along one line: whether the data is what a person authored or what a conversation chose.

| Data | Home | Why |
|---|---|---|
| Character cards, lorebooks | `roleplay` storage domain | Documents authored rarely and shared across sessions; a collection, not one config object. |
| One session's selection | Session log (`roleplay/config`) | Model-visible — it decides the system prompt and the skill catalog — so it must be reconstructable from the log. |
| The live scene | Session log (`scene/set`, `scene/remove`) | Model-written state that changes every few turns and decides what the model is told. |

Nothing here belongs in settings: a card collection is not one config object, and a settings write cannot be replayed.

## The library

`ctx.characterLibrary` stores character cards and lorebooks in one `roleplay` storage domain declared with `defineDomain`, so the schema cannot grow at runtime. Field names follow the SillyTavern V2/V3 card vocabulary wherever the two overlap, and every record carries an `extensions` passthrough of `JsonValue` fields the library never interprets — so importing a foreign card and exporting it again loses nothing.

The library owns both timestamps. `createdAt` is preserved from any existing record and `updatedAt` is stamped on write, so a caller can neither backdate a card nor claim an edit it did not make; a host clock that moved backwards still cannot produce a record the durable schema would refuse to read.

Every method has a `@Remote` twin, because authoring happens in a browser. Two reads also have synchronous forms — `peekCharacter`, `peekLorebook` — for consumers that must be in place before an agent's first request, since `agent/created` is an unawaited emit and a listener that yields first can install too late.

## The selection

`ctx.roleplayConfig` is the only writer of `roleplay/config`. Each event carries the whole selection — the card, the lorebooks, the skills, and the optional instruction override — so the fold is last-wins and no field needs a merge rule. The `roleplayConfig` projection serves it to readers; it is standing state and, unlike a todo plan, a new turn does not clear it.

`set` validates against the library as it is now: a card or lorebook nobody can resolve is rejected rather than replayed into a session with no persona and no explanation. Skill catalog membership is deliberately not checked, because the catalog is workspace- and time-dependent and a skill file removed after the choice must not make the stored selection unwritable; only the kebab-case name grammar is enforced. Both methods address a live session — there is nothing to append to otherwise.

## The scene

`dsh-roleplay-scene` owns the standing state a roleplay accumulates: who is present, where, wearing what. Two per-entry events rather than one snapshot — `scene/set` carries one whole entry and `scene/remove` drops one — because a scene is edited one subject at a time and a whole-list replacement would make the model resend every unchanged entry on each call. The `scene` projection folds the sequence by log `seq`, which is what makes replay and live state agree.

`scene_set` and `scene_remove` are the model's own writers. `type` is a merge-extensible vocabulary: the description names the common values and the tool accepts any non-empty string, so a consumer switching on it needs a documented default arm. `maxEntries` bounds the standing state, failing loud with the ceiling named rather than dropping an entry; a full scene may still update the entries it already holds. Both tools reject `{{` in model-written text, because the prompt registry interpolates variable references strictly and the log outlives the composition that wrote it.

With `sceneInPrompt: true` each agent also gets a `roleplay:scene` section at order 1, immediately after the persona. Its text is a provider evaluated at each assembly, so a scene change lands on the next request without re-registration — and invalidates prefix reuse from that position, which is the price of the model reading its own scene back.

### Seeding a card's opening scene

Selecting a card for the first time seeds that card's `initialScene` as real `scene/set` events on the same append path that records the selection. The three conditions — the card has an opening scene, the folded scene is empty, and no earlier `roleplay/config` named a character — are all read from the log rather than from memory, so a process restart between two selections does not seed twice. A later card switch seeds nothing, so a scene the model built is never silently replaced; re-seeding is a deliberate user action that states what it overwrites first.

## Installation

Three consumers read the same fold, each owning one registration:

- **The persona section.** `dsh-roleplay-prompt` registers the rendered card as the agent-scoped `deployment:persona` section. It installs synchronously on `agent/created` and re-resolves at `agent/pre-step`, the step boundary immediately before the request that must carry a changed prompt. This row and `@deepseek-ai/dsh-persona` are alternatives, never companions: both write that section name, and two writers in one layer reject at registration.
- **The lorebook context.** `dsh-roleplay-prompt` also registers a `roleplay:lore` context at order 50, whose text is resolved at each assembly from the last `scanDepth` messages. It is registered for every agent and resolves to empty while no lorebook is selected — an empty context contributes nothing, so such a session's requests match one with the row absent, and a lorebook chosen mid-conversation still starts injecting at the next request.
- **The skills.** `dsh-roleplay-session-config` promotes each selected skill into the agent's own registry layer with model invocation enabled. The skill registry merges the global layer first and the agent's last, so a skill the deployment publishes as user-only becomes model-visible for that one session and stays user-only everywhere else.

Both register through a context carrying the consumer's inject face *and* the agent's scope key, since each registry files a contribution into `scopeOf(ctx)` and neither the mounting context nor `agent.ctx` carries both.

### Lorebook keyword injection

An entry injects when one of its keys occurs in the text of the last `scanDepth` messages. `word` mode requires the key to stand alone, which is what stops `art` matching `Bartholomew`; it is defined by Unicode letter and digit classes, so a script written without spaces can never satisfy it and a Chinese or Japanese lorebook selects `substring` instead. One mode does not fit both, so the choice is required config rather than a default.

Only `text` content is scanned: reasoning is the model's own scratch work, and a tool result is machine output whose incidental vocabulary would trigger lore no one mentioned.

`maxInjectedEntries` and `maxInjectedChars` fail the assembly rather than trimming to fit, naming the ceiling, the count that breached it, and the lorebooks involved. Truncating would leave the model contradicting its own world with nothing in the transcript to explain why; a raised ceiling or a tightened key is something a person can act on.

Injection defeats prefix reuse from the snapshot's position onward whenever the matched set changes. That is the mechanism working, not a defect — a set that never changed would be a static section instead.

## Interchange

`ctx.characterCodec` reads and writes the SillyTavern V2/V3 card format and the world-info lorebook format, as JSON or as a PNG carrying the card in a `chara` (V2) or `ccv3` (V3) text chunk. It is a Provider over the library's Definition and a separate package, because the library must not learn one interchange format's field names.

The mapping is near-identity — the library record was named after the V2/V3 field set — so the interesting part is everything else. A `data` member this harness does not model is kept verbatim and re-emitted at the position it came from, `data.extensions` members pass through untouched, and the source spec is remembered so a V3 card leaves as V3. That passthrough is what makes "no data loss" a property a round-trip test can prove rather than a claim.

The one field travelling the other way is `initialScene`, which SillyTavern has no equivalent for. It rides in `extensions.dsh_roleplay.initialScene`, relying on the same unknown-member convention this codec depends on in the other direction, so a card can visit another editor and come home with its opening scene.

Identity comes from the card when this harness exported it and from its name otherwise, so re-importing an edited export updates that record while importing someone else's card of the same name adds a second.

## The browser surface

[`@deepseek-ai/dsh-client-ui-roleplay-library`](../../packages/client/ui-roleplay-library) authors records in a full-frame page opened from the sidebar foot, and is also where a card or world-info file is imported and where a stored record is exported; the bytes cross the Remote boundary base64-encoded, because the wire is JSON. [`@deepseek-ai/dsh-client-ui-roleplay-session`](../../packages/client/ui-roleplay-session) chooses the selection in a `conversation.view` tab; it reads the live value through `useProjection('roleplayConfig')` and writes through the Remote, so the browser never appends to a session log.

[`@deepseek-ai/dsh-client-ui-roleplay-scene`](../../packages/client/ui-roleplay-scene) shows the scene in a second view tab over `useProjection('scene')`, and puts one badge in the transcript at each recorded change. The badge's Definition keys each Context by the event's own `seq`, so a subject that changes three times produces three rows rather than silently rewriting one far above; every fact it shows comes from the event it matched, which is what makes a replayed transcript identical to the live one.

The library also pins cards into `sidebar.sections`, a general standing-section hole `ui-sidebar` declares for this feature and any later one. A pinned row plays that card in the current session, reading the whole selection first so a click changes the card and nothing else. The pin set is a browser preference — it changes no request and appends to no log, so it is neither in the session log nor in the storage domain.

[`@deepseek-ai/dsh-client-ui-roleplay-compose`](../../packages/client/ui-roleplay-compose) turns on the assistant-prose variant: it answers the chat view's optional `chatProseMode` question with `roleplay`, and the markdown renderer then wraps quoted dialogue in its own span and gives `**strong**` and `*emphasis*` the action tone. The decoration is found in the inline render pass rather than in a grammar, so the streaming arm, the settled arm and the plain-text projection cannot drift apart, and with the plugin composed out every message renders byte-identically to a deployment that never shipped the mode.

## Boundaries and limitations

- Keyword matching is plain keys only: no regex keys, no secondary keys, no trigger probability, no recursive scanning where injected lore triggers further lore, and no group weighting. An imported entry keeps those fields in `extensions` and they are ignored.
- A V3 card's embedded `character_book` becomes a library lorebook at import and the card records which one, so its entries are selectable for a session. Export writes the library's copy back into the card; once that lorebook is deleted, export falls back to the copy the card arrived with.
- Only one file is imported at a time: a partial failure over a folder would leave the library in a state nobody asked for.
- A card deleted after a session selected it leaves that session with the deployment persona and a warning, rather than failing the turn over a record a person removed.
- The `{{char}}` and `{{user}}` macros are expanded by the renderer; every other `{{…}}` group reaches the prompt registry, which throws on an unknown reference.
- `{{user}}` is one configured name per composition, so a deployment serving several people renders the same name for all of them.
- A selection can only be changed on a live session, and the roleplay view tabs replace the chat view while one is open, because the session `details` column is single-occupant and already taken.
- The scene panel is read-only apart from the re-seed: a person cannot edit or remove an entry the model wrote, because the scene is the model's working state and a human edit would need its own event and its own authority story.
- `maxEntries` bounds entries, not tokens, so a deployment that cares about prompt cost is bounding the wrong quantity when descriptions vary widely in length.
- A badge shows the state a change wrote, not a diff against the previous value, because only the new value is in the payload that keeps replay honest.
- A pinned character applies to the current session only: with none open the row writes nothing, because the sidebar has no notice surface and nothing to write to.
- Prose decoration is per deployment, not per session: composing `ui-roleplay-compose` in decorates every session's assistant messages, including sessions that play no character.
- Dialogue is matched within one block and only between straight double quotes or CJK corner brackets, so a quote opened inside `**…**`, a smart quote, and a quote spanning two paragraphs all stay plain text.

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — this section is byte-identical in both language sides of the page. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxcharactercodec--characterinterchangeservice"></a>

### `ctx.characterCodec` — `CharacterInterchangeService`

The SillyTavern interchange service: the browser's import and export verbs over the shared codec and the character library.

```ts cordis-catalog
/**
 * Import one character card from a JSON or PNG payload and store it.
 *
 * The stored identity comes from the card itself when this harness exported
 * it, and otherwise from its name, so re-importing a card this library
 * already holds updates that record while importing a foreign card of the
 * same name adds a second one.
 * @param base64 - the file's bytes, base64-encoded.
 * @param format - which of the two file kinds the payload is.
 * @returns the stored card.
 */
@Remote('importCard') async importCard(base64: string, format: CardExportFormat): Promise<CharacterCard>

/**
 * Write one stored card out.
 * @param id - the card's identity.
 * @param format - `json` for any card; `png` only for a card with a PNG avatar.
 * @returns the file for the browser to save.
 */
@Remote('exportCard') exportCard(id: CharacterId, format: CardExportFormat): ExportedFile

/**
 * Import one world-info lorebook and store it.
 * @param base64 - the file's bytes, base64-encoded.
 * @param name - the display name to store it under; the format carries none.
 * @returns the stored lorebook.
 */
@Remote('importLorebook') async importLorebook(base64: string, name: string): Promise<Lorebook>

/**
 * Write one stored lorebook out.
 * @param id - the lorebook's identity.
 * @returns the file for the browser to save.
 */
@Remote('exportLorebook') exportLorebook(id: LorebookId): ExportedFile
```

Source: [`packages/roleplay/character-sillytavern/src/index.ts:109`](../../packages/roleplay/character-sillytavern/src/index.ts)

<a id="ctxcharacterlibrary--characterlibrarystore"></a>

### `ctx.characterLibrary` — `CharacterLibraryStore`

Storage-domain library of character cards, lorebooks, and character memories. It owns the three record sets and offers only CRUD over them; every roleplay behaviour built on a card lives in a consumer package.

```ts cordis-catalog
/**
 * Every stored character card, ordered by name then id so a library listing
 * is stable across processes.
 * @returns the whole card set.
 */
@Remote('listCharacters') listCharacters(): Promise<CharacterCard[]>

/**
 * Read one character card.
 * @param id - the card's identity.
 * @returns the card, or `null` when no card carries that id.
 */
@Remote('getCharacter') getCharacter(id: CharacterId): Promise<CharacterCard | null>

/**
 * Read one character card without yielding. The durable table is already
 * resident once the domain is open, so this is the same read {@link
 * CharacterLibraryStore.getCharacter} performs.
 *
 * It exists because `agent/created` is an unawaited emit: a listener that
 * awaits a promise installs its contribution AFTER the driver may already
 * have assembled the first prompt. A consumer that must be in place before
 * the first request reads through here instead.
 * @param id - the card's identity.
 * @returns the card, or `null` when no card carries that id.
 */
peekCharacter(id: CharacterId): CharacterCard | null

/**
 * Create or replace one character card. `createdAt` is preserved from any
 * existing record and `updatedAt` is stamped here, so a caller can neither
 * backdate a card nor claim an edit it did not make.
 * @param input - the whole card as the author supplies it, without timestamps.
 * @returns the stored card, including both timestamps.
 */
@Remote('putCharacter') async putCharacter(input: CharacterCardInput): Promise<CharacterCard>

/**
 * Overlay whitelisted fields on one stored card atomically, and report what
 * the write superseded.
 *
 * In-process only, with no `@Remote` twin: it exists so the memory-extraction
 * apply path can write a card edit without widening what a browser may set.
 *
 * It routes through `KvTable.update` rather than
 * {@link CharacterLibraryStore.putCharacter}, whose read-then-write cannot
 * be atomic. `update` runs its function against the value current at its own
 * slot on the domain's write chain, which fixes three things together: two
 * concurrent edits to one popular card no longer lose one; the returned
 * `superseded` value is the one this write actually replaced, so an audit
 * record built from it cannot name text that was already stale; and a write
 * racing a {@link CharacterLibraryStore.deleteCharacter} fails with
 * `missing-key` instead of resurrecting the card under a fresh timestamp.
 * @param id - the card's identity.
 * @param fields - the whitelisted fields to write; an absent field is untouched.
 * @returns the stored card, the value this write superseded, and which of the
 * supplied fields actually differed from it.
 * @throws DomainError `missing-key` when no card carries that id.
 */
async updateCharacterFields( id: CharacterId, fields: Readonly<Partial<Record<EditableCardField, string>>>, ): Promise<CharacterFieldUpdate>

/**
 * Delete one character card and the memories it owns. A session that already
 * selected the card keeps its logged selection; this removes only the
 * library records.
 *
 * The card is removed FIRST and the memories after. Each delete is its own
 * job on the domain's write chain and nothing locks the span from reading
 * the memory set to finishing the loop, so a concurrent `putMemory` can
 * escape the sweep and a mid-cascade failure can leave part of it standing.
 * Removing the card first makes both harmless: every surviving memory names
 * a card nothing resolves, so injection skips it and no listing reaches it.
 * The reverse order fails worse — a still-selectable character that has
 * silently lost half its history is a state no surface can explain.
 *
 * Memory deletion is therefore best-effort and NOT transactional: a stray
 * memory naming a deleted card is unreachable rather than incorrect, and a
 * re-run of this call finishes the sweep.
 * @param id - the card's identity.
 * @returns `true` when a card record existed, `false` when it was already absent.
 */
@Remote('deleteCharacter') async deleteCharacter(id: CharacterId): Promise<boolean>

/**
 * Every memory one character owns, in a stable order across processes.
 * @param characterId - the owning card's identity.
 * @returns the character's memories, oldest first.
 */
@Remote('listMemories') listMemories(characterId: CharacterId): Promise<CharacterMemory[]>

/**
 * Every memory one character owns, without yielding, for the same reason
 * {@link CharacterLibraryStore.peekCharacter} exists: the injection path
 * reads it inside a synchronous append that must finish every throwing
 * expression before its first `session.append`.
 *
 * The order is `createdAt` ascending, then `id` lexicographically. A
 * {@link MemoryId} carries no time component, so two memories stamped in the
 * same millisecond order deterministically but NOT chronologically — the
 * tiebreak is stable across processes and across replays, which is what a
 * pinned block needs, and it is not a claim about which was written first.
 * @param characterId - the owning card's identity.
 * @returns the character's memories, oldest first.
 */
peekMemories(characterId: CharacterId): CharacterMemory[]

/**
 * Create or replace one memory. `createdAt` is preserved from any existing
 * record and stamped here otherwise, so a caller can neither backdate a
 * memory nor claim one it did not write.
 * @param input - the whole memory as the apply path supplies it, without `createdAt`.
 * @returns the stored memory, including its stamp.
 */
@Remote('putMemory') async putMemory(input: CharacterMemoryInput): Promise<CharacterMemory>

/**
 * Delete one memory permanently. There is no soft-delete and no restore.
 * @param id - the memory's identity.
 * @returns `true` when a record existed, `false` when it was already absent.
 */
@Remote('deleteMemory') deleteMemory(id: MemoryId): Promise<boolean>

/**
 * Every stored lorebook, ordered by name then id.
 * @returns the whole lorebook set.
 */
@Remote('listLorebooks') listLorebooks(): Promise<Lorebook[]>

/**
 * Read one lorebook.
 * @param id - the lorebook's identity.
 * @returns the lorebook, or `null` when no lorebook carries that id.
 */
@Remote('getLorebook') getLorebook(id: LorebookId): Promise<Lorebook | null>

/**
 * Read one lorebook without yielding, for the same reason {@link
 * CharacterLibraryStore.peekCharacter} exists.
 * @param id - the lorebook's identity.
 * @returns the lorebook, or `null` when no lorebook carries that id.
 */
peekLorebook(id: LorebookId): Lorebook | null

/**
 * Create or replace one lorebook, entries included.
 * @param lorebook - the whole lorebook record.
 * @returns the stored lorebook.
 */
@Remote('putLorebook') async putLorebook(lorebook: Lorebook): Promise<Lorebook>

/**
 * Delete one lorebook.
 * @param id - the lorebook's identity.
 * @returns `true` when a record existed, `false` when it was already absent.
 */
@Remote('deleteLorebook') deleteLorebook(id: LorebookId): Promise<boolean>
```

Source: [`packages/roleplay/character/src/index.ts:71`](../../packages/roleplay/character/src/index.ts)

<a id="ctxcharactermemoryextract--charactermemoryextractservice"></a>

### `ctx.characterMemoryExtract` — `CharacterMemoryExtractService`

One user-triggered extraction path over the live session and the character library: propose, then write the parts a person accepted.

```ts cordis-catalog
/**
 * Condense this session's current character span into a proposal.
 *
 * Writes NOTHING to the library. The only thing it appends to the session is
 * the log-only `roleplay/memory-request` record of the request it is about
 * to dispatch, appended BEFORE the dispatch so a failed call still leaves the
 * request reconstructable.
 * @param session - the live session, resolved from the caller's session id.
 * @returns the validated proposal, carrying the character it is about.
 * @throws Error when the session plays no card, the span holds no reply to
 * summarize, no route resolves, or the model reply does not validate.
 */
@Remote('propose') async propose(session: Session): Promise<MemoryProposal>

/**
 * Write exactly the parts of one proposal a person accepted.
 *
 * All-or-nothing on validation: a mismatched character or a field outside the
 * whitelist rejects the whole call rather than applying the rest, so the
 * gate's checkbox state and the library's state cannot diverge.
 * @param session - the live session, resolved from the caller's session id.
 * @param accepted - the character the proposal was about and the checked parts.
 * @returns what was written.
 * @throws Error when the accepted character is not the session's current
 * selection, a card edit names a field outside the whitelist, or a retry
 * cannot reconstruct an audit record's prior text.
 * @throws DomainError `missing-key` when the card was deleted since the proposal.
 */
@Remote('apply') async apply(session: Session, accepted: AcceptedProposal): Promise<AppliedProposal>
```

Types: [Session](session.md)

Source: [`packages/roleplay/character-llm/src/index.ts:157`](../../packages/roleplay/character-llm/src/index.ts)

<a id="ctxcharacteropeningcompose--characteropeningcomposeservice"></a>

### `ctx.characterOpeningCompose` — `CharacterOpeningComposeService`

One user-triggered composition path over the character library: build an opening, return it, and leave every durable surface as it was.

```ts cordis-catalog
/**
 * Compose one opening for a card the person has chosen but not yet recorded.
 *
 * The character is a parameter rather than a read of the session's
 * selection: the whole point is to compose before anything is recorded, so
 * at this moment the session names no card.
 * @param session - the live session, resolved from the caller's session id.
 * @param characterId - the card the opening is for.
 * @param instruction - what the person asked the opening to be, when they asked for anything.
 * @returns the composed opening, carrying its character and the route that produced it.
 * @throws Error when the session already holds a turn, the card is not in the
 * library, the instruction exceeds its ceiling, no route resolves, or the
 * model reply does not validate.
 */
@Remote('compose') async compose(session: Session, characterId: string, instruction?: string): Promise<SessionOpening>
```

Types: [Session](session.md)

Source: [`packages/roleplay/character-llm/src/opening.ts:86`](../../packages/roleplay/character-llm/src/opening.ts)

<a id="ctxroleplayconfig--roleplaysessionconfigservice"></a>

### `ctx.roleplayConfig` — `RoleplaySessionConfigService`

The per-session roleplay selection service. It owns the `roleplay/config` append path, the `roleplayConfig` projection, the greeting a first card selection speaks, and the installation of the selected skills into each agent's own registry layer.

```ts cordis-catalog
/**
 * Read one session's current selection.
 * @param session - the live session, resolved from the caller's session id.
 * @returns the selection, or `null` when the session has never made one.
 */
@Remote('get') get(session: Session): RoleplayConfig | null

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
@Remote('set') set(session: Session, config: RoleplayConfig, opening?: SessionOpening): RoleplayConfig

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
@Remote('memoryCeilings') memoryCeilings(): { maxInjectedMemories: number; maxInjectedChars: number }

/**
 * The opening scene the session's selected card carries.
 *
 * Read-only, and the preview side of {@link RoleplaySessionConfigService.reseedScene}:
 * a surface offering to re-seed compares these entries against the live
 * scene to say what re-seeding would overwrite, before asking for it.
 * @param session - the live session, resolved from the caller's session id.
 * @returns the card's opening entries in card order; empty when no card is selected.
 */
@Remote('openingScene') openingScene(session: Session): SceneEntry[]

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
@Remote('reseedScene') reseedScene(session: Session): SceneEntry[]
```

Types: [Session](session.md)

Source: [`packages/roleplay/session-config/src/index.ts:221`](../../packages/roleplay/session-config/src/index.ts)
<!-- END GENERATED cordis-surface -->
