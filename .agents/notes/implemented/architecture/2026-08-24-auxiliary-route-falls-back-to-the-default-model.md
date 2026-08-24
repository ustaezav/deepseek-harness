# Agent Note: Auxiliary calls fall back to the deployment default model

Status: implemented

English | [中文](2026-08-24-auxiliary-route-falls-back-to-the-default-model.zh.md)

## Problem

Composing an opening failed with `no adapter registered for provider "deepseek"`.

The shipped opening-compose row hardcoded `process.env.DSH_ROLEPLAY_OPENING_PROVIDER ?? 'deepseek'`. That `?? 'deepseek'` is a guess about what a deployment registered, and a deployment that registers its DeepSeek adapter under any other id — which is normal, `deepseek-official` appears throughout this repo's own fixtures — got a feature that was dead on every click.

The row was written that way because [the openings note](2026-08-23-roleplay-generated-session-openings.md) concluded the pair had to be required: `resolveRoute` had two arms, and the second — the route the session's last request used — is always empty for an opening, which by definition is composed before the session has sent anything. The stated reason the third arm was impossible was that "the live model selection lives on a mutable ref owned by the running agent's entry point, unreachable from a Remote called between turns".

That was wrong. `agentDefaultModel` is a Cordis service in the base bundle layer, and `currentSelection()` reads the live user setting. A Remote between turns can reach it.

## Decision

**`resolveRoute` takes an ordered candidate list instead of one fallback.** An explicit configured pair still wins; after it, the first candidate that resolves. Callers own their order.

**Both callers pass `[routedRoute(session), defaultRoute(ctx)]`.** One rule, and the order is what makes it behave correctly for two different calls: extraction usually runs on a session that has already spoken and lands on that session's own route, preserving the KV-cache prefix that call was designed around; an opening runs on a blank session, so its second arm is empty and it lands on the default a new Agent would pick.

**The compose row's `provider`/`model` pair becomes optional**, with the same `refine` the extraction row uses so a half-set pair is refused at load rather than dispatched with an empty model.

**The shipped web row pins nothing.** `provider: !!js process.env.DSH_ROLEPLAY_OPENING_PROVIDER` with no `??` fallback: set both env vars to pin a cheaper model, or leave them and get the deployment default.

**`defaultRoute` reads through `ctx.get('agentDefaultModel')`, not `inject`.** A deployment that mounts no default-model service still runs these calls — it just has one fewer arm. Injecting would refuse to apply the plugin at all, which turns a missing fallback into a missing feature.

## Alternatives considered

**Keeping the pair required and fixing only the shipped default.** Rejected: it fixes this deployment and leaves the trap. Any hardcoded provider id here is a guess about an adapter registry this package cannot see.

**Injecting `agentDefaultModel` as a required dependency.** Rejected: `Inject` in this vendored Cordis has no optional arm — every declared name is awaited — so a deployment without the service would silently never apply the plugin.

**Falling back to the default before the session's own route.** Rejected: it would move extraction off the route its session is speaking on, throwing away the warm provider cache that call's whole design depends on.

**Resolving the route in the browser and passing it over the Remote.** Rejected: it would let a caller name any provider on a Host-plane call, and the browser has no better answer than the Host does.

## Consequences

**A deployment can no longer make this feature dead by omission.** Omitting the pair now resolves rather than fails, so the load-time refusal the old design traded for is gone — and it was buying nothing, since the row it protected shipped a value that passed load and failed at the click.

**Extraction gained the same arm.** It could previously fail on a session that had routed nothing; it now falls back. Its remedy text changed with it, so it no longer tells a person to "send one message first" when configuring a default would also do.

**`character-llm` now references `agent-default-model`** for the type-only Context augmentation, adding it to the package's peer and dev dependencies and to its tsconfig references.

## Testing

`route.spec.ts` pins the precedence directly: configured over everything, the session route over the default, the default when the session routed nothing, and a gap skipped rather than stopping resolution. `opening.spec.ts` covers the reported failure end to end — a row pinning nothing composes on the deployment default and stamps that route into the opening's origin — plus the pinned row still winning, and the failure naming both remedies when neither is available. `memory-extract.spec.ts` covers the same new arm on the extraction side.
