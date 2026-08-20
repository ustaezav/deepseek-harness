# Agent Note: 角色扮演场景状态

Status: implemented

[English](2026-08-18-roleplay-scene-state.md) | 中文

## 问题

长时间的角色扮演会漂移。模型忘记谁在房间里、谁穿着什么、二十轮之前场景移到了哪里——而从消息历史重新推导既费 token 又容易出错。角色扮演所需的状态很小，每次只改动少数几项事实，而且必须在页面重新加载、会话恢复与日志回放后完全一致地留存。

有三件事必须一起决定：这份状态在日志中取什么形态、谁可以写它，以及它变化时读者看到什么。

## 决定

`@deepseek-ai/dsh-roleplay-scene` 拥有整套词汇：`SceneEntry` 记录、`scene/set` 与 `scene/remove` 日志事件、`scene` 投影、`scene_set` 与 `scene_remove` 工具，以及可选的 `roleplay:scene` 提示词块。工具与折叠是同一份约定的两半；拆开会把写入方和它的回放规则放进不同的包。

**采用逐条目的两个事件，而不是一个快照。** 场景是一次编辑一个对象的。整表替换——即 `todo_write` 的形态——会让模型在每次调用时重发每一个未变的条目，而在每轮只改一个条目的角色扮演中，这是主要成本。代价是投影折叠的是一个序列而不是取最后一个值；这个折叠是日志顺序的纯函数，因此实时状态与回放状态不可能分歧。

**`scene/remove` 在 id 之外携带被移除条目的 `type` 与 `name`。** 事件是 transcript（文本记录）徽标唯一可读的东西，而只带 id 的事件说不出任何名字。

**工具的严格与投影的宽容是刻意区分的。** 移除场景并不持有的 id 会被工具拒绝——跟丢了场景的模型需要被告知——而被投影容忍，因此回放的日志永不与实时折叠分歧。

**模型写入的文本不得包含 `{{`。** 提示词注册表严格插值 `{{name}}` 组并在遇到未知项时抛出，因此日志中记录的一个 `{{` 会让该会话此后每一次渲染场景的组装都失败。这条拒绝是无条件的，而不是按 `sceneInPrompt` 开关，因为日志的寿命长于写下它的那个组合。

**提示词块的文本是一个提供方，而不是一个字符串。** `PromptSection.text` 可以是在每次组装时求值的函数，因此该分区每个 agent（智能体）只注册一次，而场景变化会落在下一次请求上，无需监听器，也无需重新注册。这比 persona 那一行在 `agent/pre-step` 上重新注册的循环更简单，后者早于这个需求存在。

### 为角色卡的开场场景写入种子

第一次选择一张卡时，把该卡的 `initialScene` 作为真实的 `scene/set` 事件写入，走的是记录该选择的同一条追加路径——`RoleplaySessionConfigService.commit`，它本来就是 `roleplay/config` 的唯一写入方。`seedEvents(initialScene, foldedScene, priorCardSelections)` 是场景包中的纯函数；由 session-config 包调用，因此依赖是单向的，场景包永远不必知道什么是角色卡。

三个条件全部从日志读取：该卡有开场场景、折叠后的场景为空，且没有更早的 `roleplay/config` 指定过角色。内存中的标志会在两次选择之间发生进程重启后重复写入种子——那正是在开发中通过、在使用中失败的情形。之后再切换角色卡不会写入任何种子，因此模型构建起来的场景绝不会被静默替换。

`reseedScene` 是刻意留出的出口：它把该卡的开场条目覆盖写在现有内容之上，保留其余所有条目，而浏览器界面会在该动作可用之前列出它将替换的条目。

### transcript 徽标

Conversation Node Definition 按事件自己的 `seq` 而不是按条目 id 为每个 Context 取键。变化三次的对象是三件发生过的事；把它们折叠到一个 Context 上会让那一行停在第一次变化的锚点处并在之后被静默改写，于是读者会看到徽标出现在变化实际发生位置往上二十条消息的地方。条目 id 改为搭载在负载中，那正是追踪某一个对象的读者需要它的地方。因此每个 Context 都只处理单个事件，这正是让徽标在实时与回放中完全一致的原因。

## 曾考虑的替代方案

**用一个整场景快照事件，照搬 `todo_write`。** 因 token 成本否决：场景是一个对象一个对象地编辑的，快照会让每一个未变的条目都成为每次调用的开销。折叠多出的复杂度不过是一次 `findIndex` 和一次 `filter`。

**单独建一个 `packages/roleplay/tool-scene` 包**，沿用多数面向模型工具采用的 `tool-*` 命名。否决：工具目录 manifest（元数据清单）已经收录了非 `tool-*` 的注册方（`plan-mode`、`schedule`），完整性 glob 只强制列出 `packages/*/tool-*` 目录，而拆分会把写入方与它们必须保持一致的折叠分开。

**提供一个读回工具。** 否决：在 `sceneInPrompt: true` 时场景已经在提示词里，读取只会白费 token；关闭时模型按设计盲写。

**从 `agent/created` 写入种子。** 否决：该事件在每次恢复时再次触发，因此在那里写种子需要它自己记住做过什么——正是那条读日志的测试所要避免的标志。

**按条目 id 生成徽标**，即原计划的做法。在后果变得具体之后否决：它把「场景变了」变成了对一行已经滚过去内容的改写。

**在徽标中显示整场景差异。** 否决：事件只携带新值，而这正是让回放的 transcript 与实时的完全一致的原因。显示差异需要负载中带上旧值。

## 影响

模型在每次请求上读回自己的场景，并为此付费：这个块位于系统提示词中 order 为 1 的位置，因此每次场景变化都会从该位置起使前缀复用失效。`sceneInPrompt: false` 把缓存买回来，并让场景成为面板展示的、面向人的记录。`maxEntries` 限定常驻状态，但它统计的是条目数而不是 token 数，因此当描述长度差异很大时，关心提示词成本的部署限制的是错误的量。

若某个组合的 persona 行设置了 `complete: true`，它会抑制其他所有分区，包括场景块；二者是互斥的方案，不能叠加。

除重新写入种子外，场景面板是只读的。场景是模型的工作状态，人工编辑需要它自己的事件和自己的权威归属说明——本次改动都不是发明这两者的地方。

## 测试

`packages/roleplay/scene/tests` 在真实 `Session` 上通过真实的 `ToolRuntime` 驱动这些工具，并通过真实的提示词注册表驱动提示词块，因此断言针对的是落进日志的内容和模型读回的内容。`packages/roleplay/session-config/tests/scene-seeding.spec.ts` 通过把一个会话的日志回放进第二个宿主，显式覆盖了重启情形。`packages/client/ui-roleplay-scene/tests/scene-node.client.spec.ts` 通过真实的 `ConversationNodeAssembler` 在全部三条摄入路径上驱动徽标——替换、实时追加与旧页前插——并断言三者一致。

## 相关

- [Conversation Node assembly](2026-08-09-client-conversation-node-assembly.md) 拥有徽标所依据的引擎模型。
- [Session log version mechanism](2026-08-10-session-log-version-mechanism.md) 说明为什么两个新的 `SessionEventMap` 成员不需要提升格式版本。
