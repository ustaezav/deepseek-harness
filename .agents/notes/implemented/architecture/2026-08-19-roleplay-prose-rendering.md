# Agent Note: Roleplay prose rendering

Status: implemented

English | [中文](2026-08-19-roleplay-prose-rendering.zh.md)

## Problem

A roleplay transcript is two kinds of writing interleaved — what a character says and what a character does — and the harness drew both as one undifferentiated paragraph. Making them read differently touches the most parity-sensitive code in the browser: the markdown renderer has a streaming grammar, a settled grammar, and a plain-text projection that four existing specs hold in agreement, and a fixture corpus that pins its DOM byte-for-byte.

## Decision

Decorate at render; do not touch a grammar.

`**strong**` and `*emphasis*` are already mdast nodes, so they take a class. Quoted dialogue is not markdown at all, and the cheap-looking route — a micromark construct — is the expensive one: it would have to be written twice, once per grammar, and matched again in the plain-text projection, doubling the parity surface for a purely visual outcome. The runs are found instead in the inline render pass, which `plain-text.ts` does not go through, so the projection cannot drift from what a reader sees.

**A run is matched within one block, and a run left open at the end of the block is dropped.** The scanner carries quote state across the whole inline sequence rather than per text node, so `"hello **world**"` wraps the emphasis inside it. Dropping the unclosed run is what keeps streaming honest: a quote opened in one chunk renders as plain text until its closer arrives in a later one, instead of flickering a half-open span for every chunk in between.

**Straight double quotes and the CJK corner brackets, and nothing else.** Smart quotes, guillemets, and single quotes are excluded rather than half-supported, which is also what makes an apostrophe safe — `don't` can never open a run, because no single quote is a mark.

**The mode is a prop on `MarkdownText`, defaulting off, and the off state is proven before the on state exists.** The DOM-parity corpus was re-run against every change with the mode off, and no fixture moved a byte; the classes are `undefined` in that arm, so React emits no attribute at all.

**The switch is a cordis service, not a setting.** The chat view asks the optional `chatProseMode` service how to render assistant markdown, exactly as it already asks `chatFileMentions` for an inline-code vocabulary. `@deepseek-ai/dsh-client-ui-roleplay-compose` provides the one answer; composing it out leaves the service absent, which is the off state. The chat view reads it per render rather than once at mount, so composing the provider in or out — including a hot replacement — takes effect on the next frame.

**Three tonal tiers over existing aliases, no new theme token.** Dialogue takes the primary label, unmarked prose the secondary, action the tertiary. No font, weight, or spacing changes, so the decoration cannot reflow a transcript, and both themes follow the aliases without a second definition.

## Consequences

The switch is per deployment, not per session. A deployment that composes the plugin decorates every session's assistant prose, including sessions playing no character. A per-session switch needs the browser to read that session's roleplay selection synchronously while rendering a message, and the projection seat is a React hook rather than an imperative read, so it does not fit behind a cordis service. This is the honest limit of what Phase 7 buys, and removing one row from the web bundle patch is the whole of the off switch.

Two quote positions stay literal, both consequences of matching per block rather than per grammar node: a quote opened inside `**…**` sits in a `strong` node the scanner treats as opaque, and headings are not scanned at all. Both are stated in the package README rather than fixed by descending into nested inline nodes, where the run would have to be split across React elements that do not nest.

Colour is the entire signal. A reader who cannot separate the three tiers gets no fallback cue, and adding one — italics, an indent, a speaker gutter — is a design decision this note does not make.

`ChatNodeOwnerProps` and `ChatViewInjected` each gained one member, so every existing test constructing those faces by hand names it. That is the cost of the owner-currency pattern and was paid in two spec files.

## Alternatives considered

**A micromark construct for quoted dialogue.** `cjkFriendlyStrong.ts` proves such an extension is writable here, so this was a real option rather than a straw man. It was rejected on maintenance surface: two grammars and a projection would all have to agree about a construct that changes no meaning, and the four parity specs would be enforcing that agreement forever.

**Decorating in `AssistantMarkdown` by pre-processing the text.** Rewriting the markdown source before it reaches the parser would have made the plain-text projection and the model-visible text disagree with what the parser saw, which is the drift the whole design is avoiding.

**A user setting instead of a composed plugin.** Settings are per user and reach the browser through a loopback-only RPC; the mode belongs to how a deployment is assembled, and the composition already carries every other roleplay surface.

**Naming the package `ui-roleplay-prose`.** The plan names `ui-roleplay-compose` and hands the composer marks to it next, so the package is named for what it will hold rather than renamed a phase later. Its description states what it actually contains today.
