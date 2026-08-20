# @deepseek-ai/dsh-roleplay-session-config

English | [中文](README.zh.md)

The per-session roleplay selection: which character card a session plays, which lorebooks and skills it carries, and whether it overrides the card's own instruction. One `roleplay/config` log event per change, a `roleplayConfig` projection that folds them last-wins, and the Remote a browser writes through.

The selection is in the session log rather than in settings or in storage because it is model-visible: it decides the system prompt and the model's skill catalog, and the repository's rule is that anything reaching a model request must be reconstructable from the log alone. That is also what makes a session replayable — reading the log back reproduces the exact selection at every point in the conversation.

## Record model

| Field | Meaning |
| --- | --- |
| `characterId` | The card this session plays, or `null` for no card and the deployment's own persona. |
| `lorebookIds` | Lorebooks whose entries may inject into this session's requests. |
| `skillNames` | Catalog skills this session promotes into its own layer with model invocation enabled. |
| `rulesetEnabled` | Whether the generic roleplay ruleset is this session's whole system prompt. A session that has never chosen reads `true`. |
| `rulesetOverride` | Replaces the built-in ruleset text for this session; `null` keeps the default. |

Whole-value snapshots, not patches. Every write carries the complete selection, so the fold is the last payload and no field needs a merge rule.

## Event: `roleplay/config`

Written only by this service's `set`, never by a model-facing tool: who the model is playing is a human decision. Log-only — `deriveMessages()` ignores it, and the selection reaches the model through the ruleset section, the injected context messages, and the skill registry instead.

## Projection: `roleplayConfig`

Registered when the session-projection seam is composed; a headless assembly without the seam is unaffected. `init` is `null`, `apply` takes the whole payload, and `view` is the identity. Standing state: unlike a todo plan, a new turn does not clear it, because a selection outlives the turn that made it.

## Remote methods

- `get(sessionId)` — the session's current selection, or `null`.
- `set(sessionId, config)` — replace the whole selection, returning it exactly as recorded.

`set` is the one append path. It rejects a card or lorebook the library cannot resolve, a repeated lorebook or skill name, and a skill name outside the kebab-case grammar. Skill catalog membership is deliberately not checked: the catalog is workspace- and time-dependent, and a skill file removed after the choice must not make the stored selection unwritable.

Both methods address a live session. A session that is not resident cannot be configured — there is nothing to append to.

## Installation

Selected skills are installed at each step boundary, into the agent's own registry layer. The skill registry merges the global layer first and the agent's layer last, so a same-name entry here replaces the deployment's: a skill the deployment publishes as user-only becomes model-visible for this one session and stays user-only everywhere else. A name the agent's catalog cannot resolve is logged and skipped. The install rides `agent/pre-step` rather than `agent/created` because resolving a catalog entry yields and creation is an unawaited emit, so an install started there could land after the first request; riding the step boundary also means a mid-session change needs no second creation edge.

The selected card is not installed here. `@deepseek-ai/dsh-roleplay-prompt` consumes the same fold and owns the persona section, because two writers of one section name in one layer reject at registration and that section is its.

## Model Experience

Indirectly, through the persona section `@deepseek-ai/dsh-roleplay-prompt` renders from the chosen card and the extra entries this session's skill catalog then carries.

#### KV Cache effect

Invalidating on change: a new selection replaces the persona section and can change the skill catalog, both of which sit near the front of the request, so the first request after a change reuses no prefix. An unchanged selection re-registers nothing and costs one comparison per step.

## Known Limitations and Deferred Work

- **Lorebook entries are matched by this row's consumer, not here** — `lorebookIds` is part of the replayable selection; `@deepseek-ai/dsh-roleplay-prompt` reads the same fold and owns the keyword matching and the injected context.
- **No cold-session configuration** — `set` needs a live session to append to, so a session must be resumed before its selection can change.
- **Skill promotion carries the catalog's body** — the promoted entry is the definition the catalog resolved when the selection was last installed. A skill file edited after that is not re-read until the selection changes.
