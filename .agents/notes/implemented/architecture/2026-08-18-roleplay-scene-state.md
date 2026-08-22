# Agent Note: Roleplay scene state

Status: implemented

English | [中文](2026-08-18-roleplay-scene-state.zh.md)

## Problem

A long roleplay drifts. The model forgets who is in the room, what someone is wearing, where the scene moved to twenty turns ago — and re-deriving it from message history costs tokens and gets it wrong. The state a roleplay needs is small, changes a few facts at a time, and must survive a page reload, a resumed session, and a replayed log identically.

Three things had to be decided together: what shape that state takes in the log, who may write it, and what a reader sees when it changes.

## Decision

`@deepseek-ai/dsh-roleplay-scene` owns the whole vocabulary: the `SceneEntry` record, the `scene/set` and `scene/remove` log events, the `scene` projection, the `scene_set` and `scene_remove` tools, and the optional `roleplay:scene` prompt block. The tools and the fold are the two halves of one contract; splitting them would put a writer and its replay rule in different packages.

**Two per-entry events, not one snapshot.** A scene is edited one subject at a time. A whole-list replacement — the `todo_write` shape — would make the model resend every unchanged entry on every call, which is the dominant cost in a roleplay where one entry changes per turn. The price is that the projection folds a sequence instead of taking the last value; that fold is a pure function of log order, so live and replayed state cannot diverge.

**`scene/remove` carries the removed entry's `type` and `name`** beside its id. The event is the only thing a transcript badge may read, and an event carrying only an id can name nothing.

**Tool strictness and projection tolerance differ deliberately.** Removing an id the scene does not hold is rejected by the tool — a model that has lost track of the scene needs to be told — and tolerated by the projection, so a replayed log never diverges from the live fold.

**Model-written text may not contain `{{`.** The prompt registry interpolates `{{name}}` groups strictly and throws on an unknown one, so a `{{` recorded in the log would fail every later assembly of a session that renders its scene. The rejection is unconditional rather than gated on `sceneInPrompt`, because the log outlives the composition that wrote it.

**The prompt block's text is a provider, not a string.** `PromptSection.text` may be a function evaluated at each assembly, so the section is registered once per agent and a scene change lands on the next request with no listener and no re-registration. This is simpler than the persona row's re-register-on-`agent/pre-step` loop, which predates the need.

### Seeding a card's opening scene

Selecting a card for the first time seeds that card's `initialScene` as real `scene/set` events, on the same append path that records the selection — `RoleplaySessionConfigService.commit`, which was already the one writer of `roleplay/config`. `seedEvents(initialScene, foldedScene, priorCardSelections)` is a pure function in the scene package; the session-config package calls it, so the dependency runs one way and the scene package never learns what a character card is.

All three conditions are read from the log: the card has an opening scene, the folded scene is empty, and no earlier `roleplay/config` named a character. A flag in memory would re-seed after a process restart between two selections — the case that passes in development and fails in use. A later card switch seeds nothing, so a scene the model built is never silently replaced.

`reseedScene` is the deliberate escape: it writes the card's opening entries over whatever is there, leaves every other entry standing, and the browser surface names the entries it will replace before the action is available.

### The transcript badge

The Conversation Node Definition keys each Context by the event's own `seq`, not by the entry id. A subject that changes three times is three things that happened; folding them onto one Context would keep one row at the first change's anchor and silently rewrite it later, so a reader would watch a badge appear twenty messages above where the change occurred. The entry id rides the payload instead, where a reader following one subject needs it. Every Context is therefore a single-event business, which is what makes the badge identical live and on replay.

## Alternatives considered

**One whole-scene snapshot event, mirroring `todo_write`.** Rejected on token cost: a scene is edited subject by subject and a snapshot makes every unchanged entry a per-call expense. The fold's extra complexity is one `findIndex` and one `filter`.

**A separate `packages/roleplay/tool-scene` package**, following the `tool-*` naming most model-facing tools use. Rejected: the tool-catalog manifest already carries non-`tool-*` registrants (`plan-mode`, `schedule`), the completeness glob only forces `packages/*/tool-*` directories to be listed, and splitting would separate the writers from the fold they must agree with.

**A read-back tool.** Rejected: with `sceneInPrompt: true` the scene is already in the prompt, so a read would only spend tokens; with it off the model writes blind by design.

**Seeding from `agent/created`.** Rejected: that event fires again on every resume, so seeding there would need its own memory of what it had done — exactly the flag the log-read test exists to avoid.

**Badging by entry id**, which the original plan called for. Rejected once the consequence was concrete: it turns "the scene changed" into a mutation of a row already scrolled past.

**A whole-scene diff in the badge.** Rejected: the events carry the new value and nothing else, and that is precisely what keeps a replayed transcript identical to a live one. A diff would need the previous value in the payload.

## Consequences

The model reads its own scene back on every request, and pays for it: the block sits in the system prompt at order 1, so every scene change invalidates prefix reuse from that position onward. `sceneInPrompt: false` buys the cache back and leaves the scene a human-facing record the panel shows. `maxEntries` bounds the standing state, but it counts entries rather than tokens, so a deployment that cares about prompt cost is bounding the wrong quantity when descriptions vary widely in length.

A composition whose persona row sets `complete: true` suppresses every other section, the scene block included; the two are alternatives, not a stack.

The scene panel is read-only apart from the re-seed. The scene is the model's working state, and a human edit would need its own event and its own authority story — neither of which this change is the place to invent.

## Testing

`packages/roleplay/scene/tests` drives the tools through a real `ToolRuntime` on a real `Session`, and the prompt block through the real prompt registry, so the assertions are about what lands in the log and what the model reads back. `packages/roleplay/session-config/tests/scene-seeding.spec.ts` covers the restart case explicitly by replaying one session's log into a second host. The badge has **no** test over `ConversationNodeAssembler`: an earlier revision of this note cited one covering all three ingestion paths — replace, live append, and older-page prepend — but that file never reached the merged history, and nothing in `packages/client/ui-roleplay-scene/tests` exercises the assembler today. The claim that the three paths agree is unproven.

## Related

- [Conversation Node assembly](2026-08-09-client-conversation-node-assembly.md) owns the engine model the badge is built against.
- [Session log version mechanism](2026-08-10-session-log-version-mechanism.md) owns why the two new `SessionEventMap` members need no format bump.
