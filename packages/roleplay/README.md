# roleplay/ — character cards, scene state, and card-driven identity

English | [中文](README.zh.md)

A **character card** is a stored document describing someone a model plays: who they are, how they speak, the situation the roleplay opens in, and the opening scene it starts from. This group holds the card library, the durable scene state a roleplay accumulates as it runs, and the row that turns a selected card into an agent's system prompt.

| Package | Role | ctx key |
|---|---|---|
| `character/` | Durable library of character cards and lorebooks over one `roleplay` storage domain, with `@Remote` methods a browser editor calls | `ctx.characterLibrary` |
| `character-sillytavern/` | Provider: the SillyTavern V2/V3 card and world-info codec, plus the import and export `@Remote`s the library page calls | `ctx.characterCodec` |
| `character-llm/` | Consumer: the auxiliary model calls a person triggers about a character — extraction proposes memories and card edits, and a separate apply writes only the parts that were accepted | `ctx.characterMemoryExtract` |
| `scene/` | The `SceneEntry` record, the `scene/set` and `scene/remove` log events, the `scene` projection, the `scene_set`/`scene_remove` tools, and the scene prompt block | — |
| `session-config/` | The `roleplay/config` log event, the `roleplayConfig` projection, and the `@Remote` a browser writes one session's selection through | `ctx.roleplayConfig` |
| `prompt/` | Consumer: renders the session's selected card as the agent-scoped `deployment:persona` section | — |

The split follows where the data lives. A card is a document a person authors, edited rarely and shared across sessions, so it is durable non-session storage. A scene, and which card a session plays, are what one conversation chose: both decide what the model is told — model-visible, therefore the session log. Neither belongs in settings: a card collection is not one config object, and a settings write cannot be replayed.

`character-sillytavern/` is a Provider over `character/`'s Definition and not part of it: the library must not learn one interchange format's field names, and a second format would arrive as a second package over the same records.

`scene/` owns the whole scene vocabulary — record, events, fold, tools, prompt block — because the tools and the fold are the two halves of one contract and splitting them would put a writer and its replay rule in different packages. The opening-scene seeder is the exception it exports rather than runs: `session-config/` owns the one `roleplay/config` append path, so the seeding belongs on that path.

`session-config/` records the choice and `prompt/` consumes it. They are separate because the section a card renders to has exactly one writer, while the selection has several readers — the skill promotion here today, the lorebook injection later.

`prompt/` and [`preset/persona`](../preset/README.md) are alternatives, never companions. Both write the `deployment:persona` section, and two writers of one section name in one layer reject at registration; a roleplay preset composes this group's row instead, because `persona`'s text is required load-time config with no dynamic source.
