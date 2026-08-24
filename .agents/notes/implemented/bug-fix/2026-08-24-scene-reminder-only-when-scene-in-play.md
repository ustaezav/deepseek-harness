# Agent Note: The scene staleness reminder speaks only to a session that has a scene

Status: implemented

English | [中文](2026-08-24-scene-reminder-only-when-scene-in-play.zh.md)

## Problem

The `roleplay` preset mounts `roleplay-scene` for every session it composes, and that row's staleness reminder fired on assistant-reply count alone. A session that selected only lorebooks plays no character card, so `RoleplaySessionConfigService.commit` opens nothing and no scene block ever enters its conversation — yet at four, nine, and eighteen replies the model was handed a `<system-reminder>` saying it had not updated the scene and telling it to record who is present, where this is, and what is in play.

That is context spent on a device the session was never given, and it is worse than the cost: nothing had introduced the scene, so the reminder reads as an instruction to start keeping state nobody asked for. Every sibling in the same preset already no-ops without its own selection — the ruleset section resolves to null, and the lore injector publishes nothing while no lorebook is chosen — so the reminder was the one row that spoke about a selection that was never made.

## Decision

`SceneStaleness` tracks whether the scene is in play, and the reminder is silent until it is. The scene enters play when a block introduces it or when the model writes to it, both read from the log: a `user/message` whose source kind is `roleplay-scene`, or a `scene/set` or `scene/remove` event.

The same block also resets the streak, alongside the writes that already did. A block states the whole scene, so a session shown one and then told in the next breath that its scene is stale would be contradicting the message directly above. This matters for the session that plays a card after a long lorebook-only stretch: the replies it accumulated while the reminder was silent would otherwise all be counted against a scene that had just been stated in full.

Both facts are folded by the tracker's existing cursor, so no step walks the log twice and the scene package learns nothing about character cards — it recognizes its own block by the message source kind it declares.

## Alternatives considered

**Gate on the session's `roleplay/config` naming a character card.** The predicate the bug report names directly, and in practice equivalent, since a card selection is what injects a block. Rejected because it makes the scene package read the selection record another package owns, to answer a question its own log events already answer, and it would still fire in a session where the model had written a scene without a card.

**Gate on the folded scene being non-empty.** Rejected because it deletes the reminder's empty-scene arm, which exists on purpose: a card session that has recorded nothing yet is exactly the one that most needs the nudge.

**Gate on a block still being visible on the surface.** Rejected because a block compacted away is when the reminder matters most — the reminder carries the scene text for that reason, and `scene_read` is the other recovery.

**Leave the reminder alone and stop mounting `roleplay-scene` for card-less sessions.** Rejected because a preset is composed before a selection exists; the row must be mounted for the session that selects a card later, which is the same session that selected only lorebooks a moment ago.

## Consequences

- A lorebook-only session produces the same request it would with the reminder row absent, which is what the preset's other rows already promised.
- A session that selects a card mid-conversation starts its streak from that card's block rather than from however long it had been talking.
- A model that writes the scene with no card selected is still reminded: writing to the scene is what puts it in play.
- The tracker holds one more boolean per agent and reads one more event type; the per-step cost is unchanged.

## Testing

`packages/roleplay/scene/tests/scene-tools.spec.ts` covers a session that is never given a scene staying silent past every threshold, and a streak counted from the introducing block rather than from the session's first reply. The existing reminder cases all open with a `scene_set` call, which is the other way the scene enters play, so they pin the arm that must keep working.
