# Agent Note: 辅助调用回退到部署默认模型

Status: implemented

[English](2026-08-24-auxiliary-route-falls-back-to-the-default-model.md) | 中文

## Problem

合成开场时报错 `no adapter registered for provider "deepseek"`。

随包发布的开场合成行写死了 `process.env.DSH_ROLEPLAY_OPENING_PROVIDER ?? 'deepseek'`。那个 `?? 'deepseek'` 是对某个部署注册了什么的猜测，而任何把 DeepSeek 适配器注册成别的 id 的部署——这很常见，本仓库自己的 fixture 里到处都是 `deepseek-official`——拿到的是一个每次点击都是死的功能。

这一行之所以那样写，是因为[开场那篇 note](2026-08-23-roleplay-generated-session-openings.md) 得出结论说路由对必须必填：`resolveRoute` 只有两条分支，而第二条——会话上一次请求使用的路由——对开场来说永远是空的，因为按定义开场是在会话发送任何内容之前合成的。当时给出的、认为第三条分支不可能存在的理由是「实时的模型选择存在运行中 agent（智能体）入口所拥有的可变引用里，两轮之间被调用的 Remote 够不到」。

这是错的。`agentDefaultModel` 是 base bundle 层里的一个 Cordis 服务，`currentSelection()` 实时读取用户设置。两轮之间被调用的 Remote 够得到它。

## Decision

**`resolveRoute` 接收一个有序候选列表，而不是单一回退。** 显式配置的路由对仍然优先；其后取第一个能解析出结果的候选。顺序由调用方自己决定。

**两个调用方都传 `[routedRoute(session), defaultRoute(ctx)]`。** 一条规则，而顺序正是让它对两次不同调用都表现正确的原因：提取通常运行在一个已经说过话的会话上，落在该会话自己的路由上，保住了那次调用当初据以设计的 KV 缓存前缀；开场运行在空白会话上，第二条分支为空，落在新建 Agent 会挑的默认模型上。

**合成行的 `provider`／`model` 对改为可选**，并带上抽取行同款的 `refine`，因此半配置的路由对在加载时就被拒绝，而不是带着空 model 派发出去。

**随包发布的 web 行不钉死任何东西。** `provider: !!js process.env.DSH_ROLEPLAY_OPENING_PROVIDER`，不带 `??` 兜底：设置这两个环境变量可以钉到更便宜的模型，不设置就用部署默认。

**`defaultRoute` 通过 `ctx.get('agentDefaultModel')` 读取，而不是 `inject`。** 没有挂载默认模型服务的部署仍然能跑这些调用——只是少一条分支。注入会导致插件根本不被应用，那是把「缺一条回退」变成「缺一个功能」。

## Alternatives considered

**保留必填路由对，只修随包发布的默认值。** 否决：那只修好了这一个部署，陷阱还留着。在这里写死任何提供方 id，都是对一个本包看不见的适配器注册表的猜测。

**把 `agentDefaultModel` 作为必需依赖注入。** 否决：本仓库 vendored 的 Cordis 里 `Inject` 没有可选分支——每个声明的名字都会被等待——因此没有该服务的部署会静默地永远不应用这个插件。

**让默认模型排在会话自身路由之前。** 否决：那会把提取调用挪离它所在会话正在使用的路由，丢掉那次调用整个设计所依赖的提供方热缓存。

**在浏览器里解析路由并通过 Remote 传过来。** 否决：那会让调用方在一次 Host 平面的调用上指定任意提供方，而且浏览器给不出比 Host 更好的答案。

## Consequences

**部署再也无法因为漏配而让这个功能变成死的。** 省略路由对现在会解析成功而不是失败，因此旧设计换来的那个加载期拒绝没有了——而它本来什么也没换到，因为它保护的那一行随包发布的值能通过加载、在点击时失败。

**提取也获得了同一条分支。** 它此前会在一个尚未路由过任何请求的会话上失败；现在会回退。它的补救文案也随之改变，不再在「配置一个默认模型同样可行」的时候让人去「先发送一条消息」。

**`character-llm` 现在引用 `agent-default-model`**，用于 Context 声明合并的类型导入，因此它进入了该包的 peer 与 dev 依赖，以及它的 tsconfig references。

## Testing

`route.spec.ts` 直接钉住优先级：配置压过一切、会话路由压过默认、会话未路由过任何东西时取默认、以及跳过空缺而不是停在空缺处。`opening.spec.ts` 端到端覆盖了报告的故障——不钉任何路由的配置行会在部署默认模型上合成，并把该路由盖进开场的 origin——外加钉死的配置行仍然优先，以及两者都不可用时失败信息同时点名两条补救。`memory-extract.spec.ts` 在抽取一侧覆盖同一条新分支。
