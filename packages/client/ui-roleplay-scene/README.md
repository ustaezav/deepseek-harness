# @deepseek-ai/dsh-client-ui-roleplay-scene

English | [中文](README.zh.md)

The browser half of the roleplay scene: one tab in the conversation view ring showing the session's standing scene, and one badge in the transcript at each recorded change.

## Registrations

| Registration | Slot | Declared by |
|---|---|---|
| `ScenePanel` — the scene tab | `conversation.view` | `dsh-client-ui-conversation` |
| `sceneNodeDefinition` — one badge per change | `ctx.conversationEvents` | `dsh-client-runtime` |
| `SceneNodeView` — the badge renderer | `conversation.chat.node`, key `roleplay-scene` | `dsh-client-ui-conversation` |

Both slots belong to another package, so each registration goes through `ctx.slots.inject(…)`: apply order is unconstrained and a business service is not a declaration barrier.

Two surfaces rather than one because they answer different questions. The badge is what a reader sees while the roleplay runs — something changed, here, now. The panel is what they open when they want the whole standing state, and opening it replaces the chat view while it is open, since the view ring renders one tab at a time.

## The badge is a pure function of its event

The Definition's local id is the event's own `seq`, not the entry id: a subject that changes three times is three things that happened, and folding them onto one Context would silently rewrite a row far above the change a reader just watched arrive. The entry id rides the payload instead, where a reader following one subject needs it.

Every Context is therefore a single-event business — one `start`, no updates — and every fact the badge shows comes from `node.data`. It never reads the current scene, which is what makes a transcript replayed from history render exactly what a reader watched arrive live.

## State channels

- **`useProjection('scene')`** — the live scene, already sorted by `type`, then `name`, then `id`. Nothing is subscribed to and nothing is refreshed: a `scene/set` appended by a tool call, another window, or a resumed log arrives through the framework's own push path.
- **Local component state** — the selected card's opening scene, read once so the re-seed can say what it would overwrite, plus the confirmation's own state.
- **Injected callbacks** — `openingScene` and `reseed`, both on `ctx.remote.roleplayConfig`. The browser never appends to a session log.

## Re-seeding

The one write this package offers, and a destructive one: it replaces the entries the card names. It goes through the shared risk confirmation, which lists those live entries by name before the action is available, states that every other entry stays, and requires an explicit acknowledgement. The Host owns the append; this package owns the sentence that says what is about to happen.

## Model Experience

None, as this package registers no tool and no prompt contribution; the scene reaches the model through the scene tools and the prompt block that `dsh-roleplay-scene` owns.

#### KV Cache effect

Independent at this layer: rendering the panel or a badge sends nothing. A re-seed writes scene events whose prompt consequence belongs to the Host package that renders them.

## Known Limitations and Deferred Work

- **Opening the tab hides the transcript** — the view ring is one-at-a-time, and no additive session-scoped column is free to take instead.
- **The panel is read-only apart from the re-seed** — a person cannot edit or remove an entry the model wrote. The scene is the model's working state, and a human edit would need its own event and its own authority story.
- **A badge shows the state written, not a diff** — the events carry the new value and nothing else, which is what keeps replay identical to live.
- **Grouping follows the model's own `type` strings** — two spellings of one kind become two groups, because normalizing them here would disagree with what the log records.
