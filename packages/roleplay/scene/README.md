# @deepseek-ai/dsh-roleplay-scene

English | [中文](README.zh.md)

Standing scene state for roleplay sessions: the `SceneEntry` record, the `scene/set` and `scene/remove` log events, the `scene` projection that folds them, the two model-facing tools that write them, the `scene_read` tool that reads the fold back, and the reminder that keeps a long session from letting the state go stale.

A scene is what a roleplay needs to stay coherent across a long conversation — who is present, where they are, what they wear, what mood they are in — and it is state a model must be able to change one subject at a time. Two per-entry events rather than one whole-list snapshot: a scene is edited subject by subject, and a whole-list replacement would make the model resend every unchanged entry on each call. The cost is that the projection folds a sequence instead of taking the last value; that fold is a pure function of log order, so replay and live state cannot diverge.

## Record model

| Field | Meaning |
| --- | --- |
| `id` | Stable identity. Reusing it updates the entry; a new one adds an entry. |
| `type` | Free-form kind. Common values: `character`, `location`, `outfit`, `pose`, `prop`, `mood`. |
| `name` | Short subject label. |
| `description` | The subject's current state, in prose. |

`type` is a merge-extensible vocabulary, not a closed union. The tools accept any non-empty string and a consumer switching on it needs a documented default arm — a card or a model may legitimately track something this package never anticipated.

## Events

- `scene/set` — one entry created or replaced, carried whole.
- `scene/remove` — one entry removed, carrying the entry's `type` and `name` beside its `id` so a transcript badge can name what left the scene without reading the fold.

Both are log-only: `deriveMessages()` ignores them, so scene edits never re-enter model history as messages.

Removal is explicit; nothing expires an entry on its own. Removing an id absent from the fold leaves the projection unchanged rather than failing, so a replayed log never diverges — while the tool rejects the same call, because a model removing something that is not there has lost track of the scene and needs to be told.

## Projection: `scene`

Registered when the session-projection seam is composed; a headless assembly without the seam is unaffected. `init` is the empty scene, `apply` inserts, replaces, or deletes by entry id, and `view` returns the entries sorted by `type`, then `name`, then `id`. Comparison is by code unit rather than `localeCompare`, so the rendered order is a property of the log alone and not of the host's locale. Standing state: unlike a todo plan, a new turn does not clear it.

## Configuration

`maxEntries` is required, because it is a deployment choice this package cannot infer. It bounds how much standing state one session may carry. Every entry costs tokens each time the model reads the scene back, so the ceiling trades continuity against cost. A call that would exceed it is rejected with the ceiling named; nothing is silently dropped, and a full scene may still update the entries it already holds.

`endTurnAfterWrite` ends the agent's turn after a scene write the model already narrated, instead of taking another step. A write answers nothing — its result is a confirmation, not material to reason over — so a further step leaves the model reading `Updated scene entry ...` with nothing to do, and it writes a second reply the user never prompted. One user message then draws two. The conclusion is conditional on the model having spoken in that turn: a write arriving before any prose leaves the turn open, or the user would get a turn with no reply at all. The read tools never conclude, because they are called precisely to act on their answer. False suits an automation that drives the loop itself.

`staleReminderReplies` lists the assistant-reply counts, since the scene was last stated, at which the model is reminded that the scene is its own to maintain. The scene enters the conversation once, so in a long session the instruction to keep it current scrolls out of the model's attention long before the scene stops changing. Reminders begin only once the scene is in play — a block introduced it, or the model wrote to it — so a session that selected only lorebooks, and was therefore never given a block, is never told to keep a record it was never asked for. Each threshold fires one reminder, and both a scene write and an injected block reset the streak, so a model that records is never nagged, one just shown the whole scene is not called stale, and one that does neither is nudged a bounded number of times rather than on every step. An empty list turns the reminders off, which suits sessions short enough that the opening block is still in view.

## Seeding a card's opening scene

`seedEvents(initialScene, foldedScene, priorCardSelections)` is a pure function returning the `scene/set` payloads a session owes a card, and an empty list unless all three conditions hold: the card carries an opening scene, the session's folded scene is still empty, and no earlier `roleplay/config` in this log named a character. Every input is read from the log rather than from memory, so a process restart between two selections reaches the same answer.

The append itself belongs to [`dsh-roleplay-session-config`](../session-config/README.md), which owns the one `roleplay/config` append path and calls the seeder there. `reseedEvents(initialScene)` is the deliberate re-seed: it replaces the entries the card names and leaves every other entry standing, and the surface offering it states what it overwrites first.

## Where the scene reaches the model

The scene is not a prompt section. It enters the session's conversation once, as a logged `user/message` that [`dsh-roleplay-session-config`](../session-config/README.md) appends beside the character block, and it stays current because the model's own `scene_set` and `scene_remove` calls are already in that conversation. Injecting once rather than re-snapshotting is deliberate: a superseded context message cannot be retracted from the surface, so republishing on every edit would grow history without bound.

`renderSceneRoster(entries)` is the second, standing channel: ids and names grouped by `type`, with no descriptions, which [`dsh-roleplay-prompt`](../prompt/README.md) appends to the ruleset so it stands in the system prompt on every request. The full block cannot stand there — it would re-spend the whole scene's prose each turn and move the prompt prefix on every description edit — but the rule to keep the scene current is useless to a model that cannot see which subjects are on record, and the roster is what makes that recognizable without a `scene_read`.

The state itself is immune to compaction. `scene/set` and `scene/remove` are not surface events, so no summary can shadow them and `foldScene` is always exact. What compaction *can* fold away is the injected block, which is an ordinary message near surface position 0 — `scene_read` is the recovery for that, and the staleness reminder carries the current scene with it for the same reason.

## Render intent

Both tools present as `generic` cards with `locations` unset: a scene edit touches no file, so there is nothing for an editor to follow. `scene_set` titles the card with the subject's name and shows the description as its salient input; `scene_remove` shows the id. The decision is made here rather than retrofitted, per [adding a tool](../../../docs/cookbook/adding-a-tool.md).

## Model Experience

### Tool schema

#### What the model sees

The model sees the generated [`scene_set`, `scene_remove` and `scene_read` schemas](../../../docs/tool-catalog.md#deepseek-aidsh-roleplay-scene). The `scene_set` description names the common `type` values and states that updating versus adding is decided entirely by `id`: every recorded subject is listed with its id in brackets, that exact id replaces the entry outright, and a second id for one subject is a mistake. It also points at `scene_read` when the model is unsure whether a subject is already recorded.

#### Token effect

Fixed schema cost on every request where the tools are visible.

#### KV Cache effect

Prefix-stable while the definitions are unchanged.

### Tool-call history and result

#### What the model sees

Each `scene_set` call retains the whole entry in its arguments. Success returns exactly `Added scene entry [<id>] "<name>" (<n> in scene).` or `Updated scene entry [<id>] "<name>" (<n> in scene).`; `scene_remove` returns `Removed scene entry [<id>] "<name>" (<n> left in scene).` `scene_read` returns the same framed rendering the injected block uses. The id is echoed because it is the handle every later update needs. Stable failures are ``Error: invalid scene entry: `id` must be a non-empty string`` (and the same for `type` and `name`), ``Error: invalid scene entry: `<field>` must not contain "{{" (write plain prose; the braces are reserved for prompt variables)``, `Error: scene is full: at most <n> entries (remove one with scene_remove before adding another)`, `Error: no scene entry with id "<id>"`, and `Error: scene_set requires an owning agent session` (and the same for `scene_remove`). The `scene/set` and `scene/remove` session events are UI and replay state, not a second model message.

#### Token effect

Token growth scales with the entries the model writes, and those call arguments remain until compaction. Each result is small and fixed-shape.

#### KV Cache effect

Append-only; newly visible content follows the reusable request prefix and does not invalidate existing KV-cache entries.

### Scene context block and staleness reminder

#### What the model sees

One `Current scene:` block listing every entry grouped by `type`, one `- [<id>] <name>: <description>` line each, wrapped in `<system-reminder>` framing with the rule that the bracketed id is what `scene_set` updates. It arrives once when the session opens, again from `scene_read`, and again with each staleness reminder. A reminder leads with how many replies have passed since the last write and states that no call is needed when nothing recorded changed — a nudge answered reflexively would add a second entry for a subject already on record.

#### Token effect

Proportional to the scene's total prose and bounded by `maxEntries`, charged once at injection, once per `scene_read`, and once per fired threshold rather than on every request.

#### KV Cache effect

Append-only. The scene lives in the conversation, so a scene change no longer rewrites the system prompt and the reusable prefix survives it; each injected block follows the existing prefix.

## Known Limitations and Deferred Work

- **Nothing enforces one entry per subject** — the id rule is stated in the tool description, the injected block, the reminder, and the ruleset, but `scene_set` accepts any new id without checking whether a similar subject exists. A model that ignores all four still records a duplicate.
- **One concluding write ends the whole step's turn** — the marker is data folded across every result in the group, so a step that pairs a scene write with a tool whose answer the model still needed ends anyway. A roleplay reply rarely does both.
- **A reminder is permanent history** — every fired threshold appends a message that can never be retracted, which is why the thresholds escalate and stop rather than repeating.
- **A badge shows the state written, not a diff** — the events carry the new value and nothing else, which is what keeps a replayed transcript identical to a live one; showing what changed would require the previous value in the payload.
- **`maxEntries` counts entries, not tokens** — a deployment that cares about prompt cost is bounding the wrong quantity when descriptions vary widely in length.
- **The `{{` rejection is unconditional** — a scene entry that could never be rendered must never enter the log, because the log outlives the composition that wrote it. A model that means the braces literally cannot say so.
