# @deepseek-ai/dsh-roleplay-scene

[English](README.md) | 中文

角色扮演会话的常驻场景状态：`SceneEntry` 记录、`scene/set` 与 `scene/remove` 日志事件、折叠它们的 `scene` 投影、写入它们的两个面向模型的工具、把折叠结果回读出来的 `scene_read` 工具，以及避免长会话让状态变陈旧的提醒机制。

场景是角色扮演在长对话中保持连贯所需要的东西——谁在场、他们在哪、穿什么、心情如何——而且它是模型必须能够一次改动一个对象的状态。采用逐条目的两个事件而非整表快照：场景是一个对象一个对象地编辑的，整表替换会让模型在每次调用时重发每一个未变的条目。代价是投影折叠的是一个序列而不是取最后一个值；这个折叠是日志顺序的纯函数，因此回放与实时状态不可能分歧。

## 记录模型

| 字段 | 含义 |
| --- | --- |
| `id` | 稳定标识。复用它是更新条目；用新的则是新增条目。 |
| `type` | 自由形式的类别。常见取值：`character`、`location`、`outfit`、`pose`、`prop`、`mood`。 |
| `name` | 简短的对象标签。 |
| `description` | 该对象当前的状态，用散文描述。 |

`type` 是可合并扩展的词汇，不是封闭联合类型。工具接受任何非空字符串，据其分支的消费方需要一个有文档说明的默认分支——一张卡或一个模型完全可能正当地追踪本包从未预料到的东西。

## 事件

- `scene/set` —— 创建或替换一个条目，整条携带。
- `scene/remove` —— 移除一个条目，在 `id` 之外还携带该条目的 `type` 与 `name`，使 transcript（文本记录）徽标无需读取折叠结果即可说出离开场景的是什么。

两者都仅存于日志：`deriveMessages()` 忽略它们，因此场景编辑绝不会作为消息重新进入模型历史。

移除是显式的；没有任何机制会让条目自行过期。移除折叠结果中不存在的 id 会让投影保持不变而不是失败，因此回放的日志永不分歧——而工具会拒绝同样的调用，因为一个去移除并不存在之物的模型已经跟丢了场景，需要被告知。

## 投影：`scene`

在组合了 session-projection seam 时注册；没有该 seam 的无头组合不受影响。`init` 是空场景，`apply` 按条目 id 插入、替换或删除，`view` 返回按 `type`、再按 `name`、再按 `id` 排序的条目。比较使用代码单元而非 `localeCompare`，因此渲染顺序只取决于日志，而与宿主的区域设置无关。这是常驻状态：与待办计划不同，新的轮次不会清除它。

## 配置

`maxEntries` 是必填的，因为它是本包无法推断的部署选择。它限定一个会话可以承载多少常驻状态。模型每次读回场景时，每个条目都会消耗 token，因此这个上限是在连贯性与成本之间取舍。会超出它的调用会被拒绝并指明上限；不会静默丢弃任何内容，而且已满的场景仍然可以更新它已持有的条目。

`endTurnAfterWrite` 会在模型已经叙述过的场景写入之后结束该 agent（智能体）的回合，而不是再走一步。写入本身不回答任何问题——它的结果只是一条确认，而非可供推理的素材——因此再走一步只会让模型读到 `Updated scene entry ...` 却无事可做，于是写出第二条用户从未要求的回复。一条用户消息就变成了两条。是否结束取决于模型在该回合中是否已经开口：在任何叙述之前到达的写入会让回合保持打开，否则用户会得到一个没有任何回复的回合。读取工具永远不会结束回合，因为调用它们正是为了使用它们的答案。为假适合自行驱动循环的自动化场景。

`staleReminderReplies` 列出自上次陈述场景以来的助手回复条数，达到这些阈值时会提醒模型：场景是它自己要维护的东西。场景只会进入对话一次，因此在长会话中，「保持它是最新的」这条指令早在场景不再变化之前就已经滑出了模型的注意范围。只有当场景真正进入这个会话之后——由一个块引入，或模型自己写入过——提醒才会开始；因此一个只选了世界书、从未被注入过块的会话，不会被要求维护一份从未托付给它的记录。每个阈值触发一次提醒，场景写入与注入的块都会重置这段连续计数，因此照做的模型永远不会被唠叨，刚刚被完整展示过场景的模型不会被判为过期，而两者都没有的模型只会被有限次数地提醒，而不是每一步都提醒。空列表关闭提醒，适合那些短到开场块仍在视野内的会话。

## 为角色卡的开场场景写入种子

`seedEvents(initialScene, foldedScene, priorCardSelections)` 是一个纯函数，返回一个会话应当为某张卡写入的 `scene/set` 负载；除非三个条件同时成立，否则返回空列表：该卡携带开场场景、会话折叠后的场景仍为空，且本日志中没有更早的 `roleplay/config` 指定过角色。每一项输入都从日志而非内存读取，因此两次选择之间的进程重启会得到同样的结果。

追加动作本身属于 [`dsh-roleplay-session-config`](../session-config/README.md)，它拥有唯一的 `roleplay/config` 追加路径并在那里调用种子函数。`reseedEvents(initialScene)` 是刻意的重新写入：它替换该卡指定的条目，保留其余所有条目，而提供这一操作的界面会先说明它将覆盖什么。

## 场景如何抵达模型

场景不是提示词分区。它作为一条记入日志的 `user/message` 一次性进入会话的对话，由 [`dsh-roleplay-session-config`](../session-config/README.md) 追加在角色块旁边；它之所以保持最新，是因为模型自己的 `scene_set` 与 `scene_remove` 调用本来就在这段对话里。一次性注入而非反复快照是有意为之：被取代的上下文消息无法从 surface 上撤回，因此每次编辑都重新发布会让历史无界增长。

`renderSceneRoster(entries)` 是第二条、常驻的通道：按 `type` 分组的 id 与名称，不含描述，由 [`dsh-roleplay-prompt`](../prompt/README.md) 追加到 ruleset 之后，从而在每次请求的系统提示词中常驻。完整的块无法常驻在那里——它会在每一轮重新花掉整个场景的散文，并在每次描述编辑时挪动提示词前缀——但「保持场景最新」这条规则，对一个看不见哪些主体在册的模型毫无用处；花名册正是让这一点无需 `scene_read` 就能被辨认出来的东西。

状态本身不受压缩影响。`scene/set` 与 `scene/remove` 不是 surface 事件，因此没有任何摘要能遮蔽它们，`foldScene` 始终精确。压缩*能*折叠掉的是那条注入的块——它是一条位于 surface 位置 0 附近的普通消息——`scene_read` 就是它的补救手段，而陈旧提醒也出于同样的原因随身携带当前场景。

若某个组合的 persona 行设置了 `complete: true`，它会抑制其他所有分区，包括这一个；二者是互斥的方案，不能叠加。

## Render intent

两个工具都以 `generic` 卡片呈现且不设 `locations`：场景编辑不触及任何文件，编辑器没有可跳转的目标。`scene_set` 用对象名称作为卡片标题，并把描述显示为其显著输入；`scene_remove` 显示 id。这个决定是在此处作出的，而不是事后补上，参见[新增工具](../../../docs/cookbook/adding-a-tool.md)。

## Model Experience

### Tool schema

#### What the model sees

模型看到生成的 [`scene_set`、`scene_remove` 与 `scene_read` schema](../../../docs/tool-catalog.md#deepseek-aidsh-roleplay-scene)。`scene_set` 的描述列出常见的 `type` 取值，并说明「更新」还是「新增」完全由 `id` 决定：每个记录在案的对象都会带着方括号里的 id 列出，传入那个确切的 id 会整体替换该条目，而给同一个对象第二个 id 是错误的。它还指出：当模型不确定某个对象是否已被记录时，应调用 `scene_read`。

#### Token effect

在工具可见的每次请求上都有固定的 schema 开销。

#### KV Cache effect

只要定义不变，前缀就稳定。

### Tool-call history and result

#### What the model sees

每次 `scene_set` 调用在其参数中保留完整条目。成功时精确返回 `Added scene entry [<id>] "<name>" (<n> in scene).` 或 `Updated scene entry [<id>] "<name>" (<n> in scene).`；`scene_remove` 返回 `Removed scene entry [<id>] "<name>" (<n> left in scene).`。`scene_read` 返回与注入块相同的带框渲染。之所以回显 id，是因为它正是此后每一次更新所需要的句柄。稳定的失败信息为 ``Error: invalid scene entry: `id` must be a non-empty string``（`type` 与 `name` 同理）、``Error: invalid scene entry: `<field>` must not contain "{{" (write plain prose; the braces are reserved for prompt variables)``、`Error: scene is full: at most <n> entries (remove one with scene_remove before adding another)`、`Error: no scene entry with id "<id>"`，以及 `Error: scene_set requires an owning agent session`（`scene_remove` 同理）。`scene/set` 与 `scene/remove` 会话事件是界面与回放状态，不是第二条模型消息。

#### Token effect

token 增长随模型写入的条目数扩大，而那些调用参数在压缩之前一直保留。每条结果都很小且形状固定。

#### KV Cache effect

仅追加；新出现的内容跟在可复用的请求前缀之后，不会使已有的 KV Cache 条目失效。

### Scene context block and staleness reminder

#### What the model sees

一个 `Current scene:` 块，按 `type` 分组列出每个条目，每条一行 `- [<id>] <name>: <description>`，包裹在 `<system-reminder>` 框中，并附带规则：方括号里的 id 正是 `scene_set` 用来更新的东西。它在会话开始时到达一次，`scene_read` 时再次到达，每次触发陈旧提醒时也会到达。提醒开头会说明自上次写入以来过了多少条回复，并声明当记录在案的内容并未改变时无需调用——被条件反射式回应的提醒会给已经在案的对象再加一条，而这正是 id 要防止的失败。

#### Token effect

与场景的散文总量成正比，并受 `maxEntries` 限制；在注入时计一次、每次 `scene_read` 计一次、每个触发的阈值计一次，而不是每次请求都计。

#### KV Cache effect

只追加。场景存在于对话中，因此场景变化不再改写系统提示词，可复用前缀得以保留；每个注入的块都跟在既有前缀之后。

## Known Limitations and Deferred Work

- **没有任何机制强制「一个对象一条记录」** —— id 规则在工具描述、注入块、提醒和规则集这四处都有说明，但 `scene_set` 接受任何新 id，并不检查是否已存在相似对象。四处都无视的模型仍然会记下重复条目。
- **一次结束回合的写入会终结整个步骤的回合** —— 该标记是在整组结果上折叠的数据，因此当一个步骤把场景写入和一个模型仍需要其答案的工具放在一起时，回合仍会结束。角色扮演的回复很少两者兼有。
- **提醒是永久的历史** —— 每个触发的阈值都会追加一条永远无法撤回的消息，这正是阈值逐级递增并最终停止、而不是反复重复的原因。
- **徽标显示写入后的状态，而非差异** —— 事件只携带新值，这正是让回放的 transcript 与实时的完全一致的原因；显示变化了什么需要负载中带上旧值。
- **`maxEntries` 统计的是条目数，不是 token 数** —— 当描述长度差异很大时，关心提示词成本的部署限制的是错误的量。
- **对 `{{` 的拒绝是无条件的** —— 一个永远无法被渲染的场景条目决不能进入日志，因为日志的寿命长于写下它的那个组合。想要字面表示花括号的模型无法表达这一点。
