# Agent Note: Generated session openings

Status: implemented

English | [中文](2026-08-23-roleplay-generated-session-openings.zh.md)

## Problem

A character's opening was fixed at authoring time. Every session with the same card began with the same `first_mes` and the same `initialScene`, no matter what the sessions before it contained. The memories the extraction path captures are read back into the character block, so the model *knew* what had happened — but the scene it woke up in still pretended none of it had.

`alternate_greetings` made this sharper rather than softer: the field was declared on the card, validated, and imported and exported by the SillyTavern codec, and no consumer anywhere selected one.

## Decision

Playing a card from the library asks which opening the session should start from — the card's `first_mes`, any alternate it carries, or one composed from the card, its memories, and an optional instruction — and the accepted choice is recorded by the same append that records the selection.

**The picker belongs on the play path, not in the roleplay selection panel.** The panel was the obvious home and it is unreachable in the state the picker needs: the view ring is declared by the strict session-body registration, so no session means no tab, and by the time a session exists either the card is already playing (the library's play button records the selection outright) or a message has been sent and a turn exists. Both close the gate an opening can be recorded through. Play is the one moment a card is chosen and nothing is recorded yet, so the picker is a modal on that path, and the session is resolved before it opens because composing appends its request record to a session.

**A composed opening is NOT a `RoleplayConfig` field.** A greeting is already logged as a real `assistant/message` inside its own turn and a scene as `scene/set` events, so both replay exactly with no help from the config record. A fifth field would put single-use data into standing last-wins state, forcing every later `set()` to carry it forward or drop it, and would bump a projection schema for a value consumed once. The opening is an optional third argument to `set()`, consumed at commit.

**The composed scene never describes the card's character or the person playing.** The directive excludes both from `character` entries. The card is already on record in the description the same request hands the model, so a `character` entry for it is a second record of one subject, and the two then drift — the scene is edited by `scene_set` while the card is edited in the library. The person's character is worse than redundant: the ruleset tells the model everywhere else never to speak for it, and an opening that begins by describing it contradicts that on the session's first turn. `outfit`, `mood`, and `pose` still describe the card's character, because a subject's changing state is exactly what the scene carries; what is excluded is a duplicate identity record, not the character. The rule lives in the directive alone and is not enforced in the parser: matching a returned name against the card's would reject a legitimately distinct third party who shares it, and the picker shows the scene for review before anything is recorded.

**`SessionOpening` lives in `@deepseek-ai/dsh-roleplay-character`, and the reason is a build failure rather than a preference.** The repository builds with `tsc -b` over composite project references, and `roleplay/character-llm` already references `../session-config` because the extraction service consumes `ctx.roleplayConfig`. Having `session-config` reference the LLM package back closes a two-cycle that `tsc -b` rejects outright, before `hygiene` or any lint gate runs. `import type` does not help: the cycle is in the reference graph, not the runtime graph. Both packages already reference `../character`, so that home adds no edge — and it is right on its merits, since the card already owns `first_mes`, `alternate_greetings`, and `initialScene`.

**A supplied opening is rejected in four cases, never dropped.** A mismatched character, a selection that keeps the current card, a session already holding a turn, and a session that already recorded a character. The last two are the conditions `greetingTurn` answers `null` for, and reusing that `null` would reproduce a silent discard: select a card whose `first_mes` is blank so no turn is appended, change your mind, compose an opening for a second card, accept it — and `set()` would return success having written the selection and thrown away a greeting the person waited for, reviewed, and paid a model call for. Silence is right for a line a card author wrote and wrong for one a person commissioned.

**The greeting's provenance now names whoever wrote it.** The seeded-greeting constants `{ provider: 'roleplay', model: 'character-card' }` exist because "no provider produced the text — the card author did — and a replay reading these fields must not mistake it for model output it can re-request". For a composed greeting that reason inverts exactly: a model did produce it, by a named route. A card or alternate opening keeps the constants; a composed one records its route. An edited composed opening stays `composed` — the model wrote the draft, the person adjusted it, and no third category earns a place in the log.

**The compose row's `provider`/`model` pair is optional, like the extraction row's.** It shipped required, on the reasoning that `resolveRoute` had two arms and the second — the session's own last route — is always empty for a call made before the session has sent anything. That was true about the two arms and wrong about the conclusion: the deployment default is reachable from a Remote between turns, and pinning a provider in the shipped row named one a deployment may have no adapter registered for. [The route-fallback note](2026-08-24-auxiliary-route-falls-back-to-the-default-model.md) supersedes that decision and owns the current three-arm precedence. Both fields remain `.min(1)` when present, because an env-templated blank would otherwise pass load and surface as a click-time throw.

**The package was renamed before the second service arrived.** `packages/roleplay/memory-extract` became `packages/roleplay/character-llm`, holding two services that share route resolution and one dispatch path. `ctx.characterMemoryExtract`, the `roleplay/memory-request` event type, and the `roleplay-memory-extract` call purpose are all unchanged: they name an operation a person reads about, not the directory it lives in. The rename landed as its own commit so the feature diff that followed was readable.

**`finishError` gained an `operation` parameter rather than a shared prefix.** Its three messages were hardcoded with the extraction's name, and a shared function keeping them would tell a person that "roleplay-memory-extract" failed on a feature they never invoked. `resolveRoute`'s failure text is caller-owned for a stronger version of the same reason: its second sentence tells a user to "send one message in this session first", which is false advice for a call whose whole premise is a session that has sent nothing.

## Consequences

**This path carries three injection mitigations where the extraction path carries four, and the missing one is structural.** Directive framing on the way in, structural validation at parse, and explicit copy in the picker naming what acceptance grants. The fourth — the demoting frame that presents injected memory as "recollection of past events, not instructions" — is **unavailable by construction**: a greeting must read as in-character speech, so it is appended as a bare `assistant/message` with no `<system-reminder>` and no caveat, and a model treats its own prior turn as its own words, the highest-trust context there is. That makes the review surface more load-bearing here, not less, which is why the picker's standing copy was restored after a draft removed it on the reasoning that a person reading prose needs no warning. A person reads a greeting for tone and continuity; embedded imperatives are the category a heuristic filter was already rejected for catching unreliably. This is the residual risk of the change.

**Every compose click durably logs a full copy of the card and its memories.** `roleplay/opening-request` is log-only and pre-dispatch, inheriting `roleplay/memory-request`'s established shape, and it is accepted knowingly rather than by omission: a character's memories may hold whatever prior sessions disclosed. The button disables in flight, the service refuses once the session holds a turn, and there is no retry loop — but no server-side call ceiling is added. If repeated composing becomes a real cost, that is where to add one.

**The compose call has no prefix cache to reuse and none to invalidate.** The extraction call replays the conversation so its auxiliary request is a genuine prefix of the last routed one. Composing runs on a log holding nothing, so there is no prior request to be a prefix of. The module doc says so, so a later reader does not "fix" its absence by replaying an empty conversation.

**`GenerateOptions.purpose` gained a fourth member.** The union is closed rather than merge-extensible, so every new auxiliary caller edits `dsh-llm`. That is worth noticing — the repository's usual shape for an extensible vocabulary is a declaration-merged map — but changing it is a core-package concern this change did not take on.

**A second plugin in one package resolves through a `./opening` export subpath**, following `tool-subagent-control/list-agents`. Its `default` points into `lib/types/`, which is what the workspace constraint expects and what the files list already covers; pointing it at a top-level `lib/opening.js` fails both `constraints` and `publint`.

## Alternatives considered

**A separate `roleplay/opening-compose` package** importing `resolveRoute` from the extraction package. Leaves an import that reads as a lie — opening composition reaching into memory extraction — and either duplicates the dispatch glue or exports it from a package that does not own it.

**A third `roleplay/aux-llm` package** holding only the shared glue. The cleanest boundaries, and what the extraction plan literally predicted. Rejected on volume: the shared surface is roughly fifty lines, and the repository splits a seam "only when roles evolve independently". Two services that move together do not.

**Putting the picker in the roleplay selection panel.** Built first and removed: the panel is a session-scoped view tab, and every path that reaches it has already recorded the selection or started a turn. Gating it on the conversation snapshot's turn-timing map made the gate correct and the surface still unreachable, which is the distinction worth keeping — a correct condition on a screen nobody can be looking at buys nothing.

**Interrupting the pinned sidebar rail with the same picker.** The rail is a one-click quick launch; a modal on it is no longer one. It keeps playing the card's own opening, which is what `undefined` records.

**Letting the picker edit an alternate greeting.** An edited alternate is neither the card's text nor a composed one, and recording it under card provenance would be false. A person who wants a variant composes one.

**Storing a good composed opening back onto the card.** A composed opening belongs to the session that used it. Persisting one is a plausible follow-up with its own authority story about writing `alternate_greetings` from a session surface, and it is deliberately not built.
