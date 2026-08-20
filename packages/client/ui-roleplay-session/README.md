# @deepseek-ai/dsh-client-ui-roleplay-session

English | [中文](README.zh.md)

The browser half of the per-session roleplay selection: one tab in the conversation view ring that shows what this session plays and lets a person change it — the character card, the lorebooks, the skills, and the instruction override.

## Registrations

| Registration | Slot | Declared by |
|---|---|---|
| `RoleplayPanel` — the selection tab | `conversation.view` | `dsh-client-ui-conversation` |

The target slot belongs to another package, so the registration goes through `ctx.slots.inject('conversation.view', …)`: apply order is unconstrained and a business service is not a declaration barrier.

The view ring renders one tab at a time, so opening this tab replaces the chat view while it is open. That is the accepted trade-off: the session `details` column is `kind: 'single'` and ui-conversation occupies it, so a panel beside the transcript does not exist to take.

## State channels

- **`useProjection('roleplayConfig')`** — the live selection. Nothing is subscribed to and nothing is refreshed: an event appended anywhere, including by a resumed log or another window, arrives through the framework's own push path.
- **Local component state** — the draft being edited and the three catalogs the pickers offer. The projection is the authority: when it changes, the draft resets to it rather than being silently kept, so an externally recorded selection is never overwritten by a stale box.
- **Injected callbacks** — the two library listings and the write verb, from `ctx.remote.characterLibrary` and `ctx.remote.roleplayConfig`; the skill catalog from the carrier's own session-addressed `skill.list` RPC, which is the same source every other skill surface reads.

The panel holds no records, only ids: it echoes back what a listing gave it, and the Host resolves each against the library on every write. The browser never appends to a session log.

## Saving

Explicit. The draft is compared field by field against the live selection, so an untouched panel offers no save, and a save records the whole selection as one event — there are no partial updates. A recorded change takes effect on the session's next request.

## Model Experience

None, as this package registers no tool and no prompt contribution; what it records reaches the model through the roleplay prompt row and the skill registry.

#### KV Cache effect

Independent at this layer: rendering this tab sends nothing. A saved selection changes the next request's prompt and skill catalog, and that cache consequence belongs to the Host consumers that install them.

## Known Limitations and Deferred Work

- **Opening the tab hides the transcript** — the view ring is one-at-a-time, and no additive session-scoped column is free to take instead.
- **No card preview** — the panel names the selected card but does not render the prompt it would produce. Seeing the assembled text belongs with a prompt-inspection surface, not with a picker.
- **Lorebook selection shows no match preview** — a selected lorebook injects through `@deepseek-ai/dsh-roleplay-prompt`, but the panel does not show which entries the current conversation would trigger.
- **No concurrent-edit story** — an external change resets the draft, so a person editing at the moment another window saves loses what they had typed.
