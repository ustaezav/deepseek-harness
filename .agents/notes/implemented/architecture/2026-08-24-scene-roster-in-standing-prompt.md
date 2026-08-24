# Agent Note: The scene roster stands in the prompt so the keep-it-current rule can be acted on

Status: implemented

English | [中文](2026-08-24-scene-roster-in-standing-prompt.zh.md)

## Problem

The roleplay ruleset already told the model, on every request, to record a scene change in the same reply it narrates the change in. Models did not comply. What did produce compliance was the staleness reminder — and the difference between the two channels is not emphasis but content: the reminder carries the scene text, the ruleset carries only the rule.

That is the whole failure. The descriptions are shown once, at the session's opening, and scroll away. Forty replies later the model has the instruction but not the record, so it cannot tell whether the outfit it just narrated belongs to a subject the scene holds. The offered recovery is `scene_read`, a visible tool round-trip in the middle of a reply, and models skip it. Compliance tracked state being in view, not the rule being stated, and the reminder was the only channel that put state back in view.

The obvious repair — put the scene in the prompt — is the design this codebase already removed. A full block re-sent on every request re-spends the scene's whole prose each turn and moves the prompt prefix on every description edit, which is the frequent change in a roleplay. Injecting per step is closed off from the other side: model-visible implies logged, so every injection is permanent, unbounded history.

## Decision

`resolveRuleset` appends a roster — ids, types, and names, no descriptions — to whatever ruleset a session resolved, rendered by `renderSceneRoster` in the scene package over `foldScene`. It is last in the standing text, so it sits nearest the conversation, and it rides a `rulesetOverride` rather than living inside the default text: a session that replaced the ruleset still needs to know which subjects its `scene_set` ids address.

Dropping the descriptions is what makes standing on every request affordable, and it is not a compromise on the failure being fixed. The model does not need to re-read what a subject says in order to notice it changed — it needs to know the subject is on record and under which id. `scene_read` remains the way to the descriptions, now asked for a reason the model can recognize.

The split also buys the cache property. A `scene_set` that rewrites a description leaves the standing text byte-identical, so the turn-by-turn change costs no reuse at all. Only a subject joining, leaving, or being renamed moves the text, and because the roster is last, such a change preserves the ruleset prefix ahead of it.

An empty scene renders `Nothing is on record in the scene yet.` rather than nothing, because the ruleset points at the roster unconditionally: a session whose scene is empty must read that as an empty record, not a missing one.

The ruleset paragraph was rewritten in the same change. It previously said the scene "is not repeated on every request", which the roster makes false, and a standing prompt that contradicts its own appended text is worse than either half alone.

Re-resolution needed no new plumbing: `installRuleset` already re-resolves at every `agent/pre-step` and re-registers when the text changes, which is the path a mid-session selection change already used.

## Alternatives considered

**Return the full scene from `scene_set` and `scene_remove` instead of a one-line confirmation.** Proposed alongside the roster and rejected on inspection. `concludeAfterWrite` ends the turn on a write the model already narrated, so in the common case — narrate, then record — the model never reasons over that result at all and only meets it as scrollback. The result is permanent history re-sent every turn thereafter, so a full scene there is a recurring cost for a message read once as background; the cheap variant, returning the roster, is exactly what the standing text now carries and is therefore redundant.

**Put ids, names, and descriptions in the standing text.** Rejected: it is the design that was removed, for the reason it was removed. Every description edit would invalidate the prefix and re-spend the scene's prose.

**Replace the reply-count reminder with a signal-driven one** — check the last reply for a recorded subject's name and remind with only those subjects. Not rejected, deferred: it is a better trigger than a blind counter and the matcher already exists in this package, but it is still a nudge after the fact. The roster addresses why the model did not act in the first place. This is the follow-on if the roster alone does not move compliance.

**Make scene updates part of the reply text**, parsed into events rather than called as tools. Rejected as a redesign of the tool contract and of `endTurnAfterWrite`, far past what the symptom justifies.

**A `Config` field gating the roster.** Rejected: it is derived, not deployment-varying. The default ruleset already names `scene_set`, `scene_remove`, and `scene_read` unconditionally, so a composition that mounts this row without the scene row is already assuming both, and one more field would be a knob with no honest setting.

## Consequences

- The standing text grows by roughly one short line per scene entry, on every request, for the life of the session.
- Description edits — the frequent change — cost no prefix reuse. Roster changes cost reuse of the message history, which is a real charge on a long session with a churning cast.
- `roleplay-prompt` now peer-depends on `roleplay-scene`. The direction matches `roleplay-session-config`, which already depends on it, and the scene package still learns nothing about character cards.
- Whether this actually raises compliance is not established here. The evidence is correlational — the state-carrying channel gets compliance and the rule-only channel does not — and the keyless snapshot lane replays recorded model responses, so it cannot measure a live model's behavior change. Confirming it needs real-API sessions.

## Testing

`packages/roleplay/scene/tests/seed-and-render.spec.ts` pins the rendered roster: the empty-scene line, the grouping by `type`, and the absence of descriptions. `packages/roleplay/prompt/tests/roleplay-prompt.spec.ts` covers it reaching the assembled persona section, and pins the cache property directly — a description edit leaves the standing text identical while a new subject changes it. The existing ruleset-choice tests state which ruleset was resolved and let a shared helper carry the appended roster, so they still fail if the wrong ruleset wins.
