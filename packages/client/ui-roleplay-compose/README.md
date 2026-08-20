# @deepseek-ai/dsh-client-ui-roleplay-compose

English | [中文](README.zh.md)

The browser half of the roleplay text surfaces. Two contributions, no UI of its own: it answers the chat view's optional prose-mode question with `roleplay`, so assistant dialogue and action render distinctly in the transcript, and it offers the composer three marks a user can put on their own turn.

## Registrations

| Registration | Seam | Declared by |
|---|---|---|
| `chatProseMode` — the `roleplay` prose variant | `ctx.provide`, read via `ctx.get` | `dsh-client-ui-conversation` |
| The `roleplay` mark source — `/dialogue`, `/action`, `/narration` | `ctx.inputTriggers.registerSource` | `dsh-client-ui-input-trigger` |

The chat view reads the service per render rather than once at mount, so composing this plugin in or out — including a hot replacement — takes effect on the next frame. An absent service is the off state: every message then renders exactly as it does in a deployment that never shipped the mode.

## What the mode changes

Decoration only, applied in the markdown renderer's inline pass:

- **Quoted dialogue** — a run between matched quote marks is wrapped in its own span and takes the full-contrast label. Straight double quotes and the CJK corner brackets `「…」` and `『…』` open a run; nothing else does, so an apostrophe in `don't` can never open one.
- **Action and description** — `**strong**` and `*emphasis*` recede to the tertiary label. Unmarked prose sits between the two, reading as narration.
- **Everything else** — unchanged, down to the byte.

The grammars never see the mode. Quoted speech is not markdown, so adding a micromark construct for it would have forced matching changes in both the streaming and settled grammars and in the plain-text projection; the run is found and wrapped at render instead, which is why the plain-text projection cannot drift from what a reader sees ([the decision record](../../../.agents/notes/implemented/architecture/2026-08-19-roleplay-prose-rendering.md)).

## The marks

A picked mark becomes one draft chip, and the chip becomes a literal marker — `[Dialogue] `, `[Action] `, `[Narration] ` — when the message is submitted. The log therefore stores exactly what the model reads, with no session event and no new message data.

**A mark is a prefix, not a wrapper.** The slash pipeline hands a source the span of the slash token alone, so a source can replace that token and nothing else; wrapping text the user already typed is not reachable from outside `dsh-client-ui-conversation`. A prefix says the same thing to the model, and no wrapper was ever going to change how the browser draws the turn — a user's own message renders as literal text, never through the roleplay markdown variant above.

**The markers mean nothing on their own.** `dsh-roleplay-prompt`'s `inputMarks` config adds the paragraph that defines all three; a deployment shipping this plugin without it teaches the model nothing, and one setting it without this plugin carries a paragraph about marks nobody can produce.

## Scope of a run

A run is matched within one block and never across blocks. It carries across the inline nodes inside it, so `"hello **world**"` wraps the emphasis too, and a quote left open at the end of the block stays literal text. That last rule is what keeps a streaming reply from flickering a half-open span: the opening quote renders plain until its closer arrives in a later chunk.

Two limits follow from matching per block rather than per grammar node: a quote opened inside `**…**` is not a run of its own, and headings are not scanned at all.

## Model Experience

None, as this package registers no tool and no prompt contribution; it changes only how prose the model already sent is drawn, contributing to no request and appending to no session log.

#### KV Cache effect

None, for the same reason: nothing this package produces reaches a model request, so no prefix is invalidated.

## Known Limitations and Deferred Work

- **The mode is per deployment, not per session** — composing this plugin in decorates every session's assistant prose, including sessions that play no character. A per-session switch needs the browser to read the session's roleplay selection synchronously during render, which the projection seat does not offer.
- **Only two quote families** — smart quotes, guillemets, and single quotes stay literal rather than being half-supported.
- **Colour is the whole signal** — the three tiers are tonal, with no font or spacing change, so a reader who cannot separate them has no fallback cue.
