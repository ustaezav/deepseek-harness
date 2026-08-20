# @deepseek-ai/dsh-roleplay-character

English | [中文](README.zh.md)

The durable character library: character cards and lorebooks in one `roleplay` storage domain, exposed in-process as `ctx.characterLibrary` and to a browser through the same methods' `@Remote` declarations.

Authoring is a human action. No model-facing tool writes here, so there is only one authoring path and no second validation surface to drift from this one.

## Storage

One domain, declared once with `defineDomain` so its layout cannot grow at runtime:

```
domain 'roleplay'
  characters  key <CharacterId>  -> CharacterCard
  lorebooks   key <LorebookId>   -> Lorebook
```

Session-scoped state is deliberately absent: which card a session plays is model-visible, so it belongs in the session log, not here.

## Record model

Field names follow the SillyTavern V2/V3 character-card vocabulary wherever the two overlap, so a codec for that format is a pure translation with no field renaming.

| Field | Meaning |
| --- | --- |
| `id` | Stable identity; also this record's storage key. |
| `name` | Display name, and the name the model is told it is playing. |
| `description`, `personality`, `scenario` | Who the character is, how they behave, and the situation the roleplay opens in. |
| `first_mes`, `alternate_greetings` | Opening messages, offered to a session rather than sent automatically. |
| `mes_example` | Example exchanges demonstrating the character's voice. |
| `system_prompt` | The card's own instruction override. A session-level override wins over it. |
| `post_history_instructions` | Instructions re-stated after the message history. |
| `tags`, `creator`, `character_version`, `avatar` | Library metadata; `avatar` is a `data:` URI so a card is self-contained. |
| `initialScene` | The opening scene the card carries, as `SceneEntry[]`. |
| `extensions` | Unknown fields, preserved verbatim. |
| `createdAt`, `updatedAt` | Owned by the store, not by the caller. |

`extensions` exists from the first commit specifically so an importer never has to migrate stored records to stop losing data. It holds any JSON value under any key — JSON rather than `unknown` because these records cross both the durable boundary and the Remote boundary, and a field that cannot round-trip through JSON was never going to survive storage either. `initialScene` is a card's opening scene, never the live scene: a session seeds those entries as real `scene/set` events the first time it selects the card, so replay reads them back instead of re-running a seeder.

## Service: `CharacterLibraryStore` (ctx key: `characterLibrary`)

`listCharacters`, `getCharacter`, `putCharacter`, `deleteCharacter`, and the matching four lorebook methods. Every one carries a `@Remote` declaration, so the browser editor calls exactly the methods a host consumer calls — there is no second, weaker validation path.

`putCharacter` takes the card without timestamps and owns both: `createdAt` is preserved from any existing record and `updatedAt` is stamped at the write. A caller can therefore neither backdate a card nor claim an edit it did not make. Records are validated against the durable schema before storage, so an in-process caller and a browser caller are rejected by the same rule with the same message.

Listings are ordered by display name then id, by code-unit comparison, so a library reads the same way in every process.

## Model Experience

Indirectly, through `@deepseek-ai/dsh-roleplay-prompt`, which reads a selected card from this library and renders it as that agent's `deployment:persona` section; this package registers no tool, prompt, or session event of its own.

#### KV Cache effect

Independent: library reads and writes never touch a request prefix. Editing the card a live session already selected changes what that consumer renders on its next assembly, and the cache consequence is that consumer's to document.

## Known Limitations and Deferred Work

- **No import or export codec here** — the record model is shaped for SillyTavern V2/V3 and `extensions` preserves what a codec would otherwise drop, but the codec itself is `@deepseek-ai/dsh-roleplay-character-sillytavern`, a separate Provider package over these records.
- **Deleting a card does not touch sessions that selected it** — a session's selection is a logged fact and stays readable; a consumer resolving a deleted card must decide what to do about the absence.
- **A record type crossing the Remote boundary must live on `./types`** — the strict codec generator refuses a boundary type reachable only from the package root, so `CharacterCard`, `Lorebook`, and their ids are exported from `@deepseek-ai/dsh-roleplay-character/types` and a new one has to go there too.
- **No cross-record transaction** — a write touches one record, so an editor saving a card and a lorebook together can observe one landing without the other.
