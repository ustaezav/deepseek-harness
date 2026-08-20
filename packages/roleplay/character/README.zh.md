# @deepseek-ai/dsh-roleplay-character

[English](README.md) | 中文

持久的角色卡库：角色卡与 lorebook 存放在一个 `roleplay` 存储域中，进程内以 `ctx.characterLibrary` 暴露，并通过同一批方法上的 `@Remote` 声明暴露给浏览器。

编写是人的动作。没有任何面向模型的工具在这里写入，因此只有一条编写路径，也不存在会与它漂移的第二个校验面。

## 存储

一个域，用 `defineDomain` 声明一次，因此它的布局无法在运行时增长：

```
domain 'roleplay'
  characters  key <CharacterId>  -> CharacterCard
  lorebooks   key <LorebookId>   -> Lorebook
```

会话作用域的状态被刻意排除在外：一个会话扮演哪张卡对模型可见，因此属于会话日志，而不属于这里。

## 记录模型

字段名在与 SillyTavern V2/V3 角色卡词汇重合之处一律沿用其命名，因此该格式的编解码器是纯粹的转换，无需重命名任何字段。

| 字段 | 含义 |
| --- | --- |
| `id` | 稳定标识；同时也是本记录的存储键。 |
| `name` | 显示名称，也是告知模型它所扮演的名字。 |
| `description`、`personality`、`scenario` | 角色是谁、如何行事，以及角色扮演开场的情境。 |
| `first_mes`、`alternate_greetings` | 开场消息，提供给会话选用而不自动发送。 |
| `mes_example` | 展示角色语气的示例对话。 |
| `system_prompt` | 角色卡自带的指令覆盖。会话级的覆盖优先于它。 |
| `post_history_instructions` | 在消息历史之后重述的指令。 |
| `tags`、`creator`、`character_version`、`avatar` | 库元数据；`avatar` 是 `data:` URI，因此一张卡是自包含的。 |
| `initialScene` | 角色卡携带的开场场景，类型为 `SceneEntry[]`。 |
| `extensions` | 未知字段，原样保留。 |
| `createdAt`、`updatedAt` | 由存储拥有，而非调用方。 |

`extensions` 从第一次提交起就存在，正是为了让导入方永远不必迁移已存储的记录才停止丢数据。它以任意键保存任意 JSON 值——用 JSON 而非 `unknown`，是因为这些记录同时跨越持久化边界与 Remote 边界，而一个无法完整往返 JSON 的字段本来也不可能在存储中留存。`initialScene` 是一张卡的开场场景，绝不是实时场景：会话在第一次选择该卡时把这些条目作为真实的 `scene/set` 事件写入，因此回放读回的是事件本身，而不是重新执行一次种子逻辑。

## 服务：`CharacterLibraryStore`（ctx 键：`characterLibrary`）

`listCharacters`、`getCharacter`、`putCharacter`、`deleteCharacter`，以及对应的四个 lorebook 方法。每一个都带有 `@Remote` 声明，因此浏览器编辑器调用的正是宿主消费方调用的那些方法——不存在第二条更弱的校验路径。

`putCharacter` 接收不含时间戳的角色卡并拥有这两个字段：`createdAt` 从已有记录中沿用，`updatedAt` 在写入时打戳。因此调用方既不能给一张卡倒填日期，也不能声称一次它没有做过的编辑。记录在存储前按持久化 schema 校验，因此进程内调用方与浏览器调用方被同一条规则、同一条消息拒绝。

列表按显示名称再按 id 排序，使用代码单元比较，因此同一个库在任何进程中读起来都一致。

## Model Experience

间接体现：通过 `@deepseek-ai/dsh-roleplay-prompt`，它从本库读取选定的角色卡并渲染为该 agent（智能体）的 `deployment:persona` 分区；本包自身不注册任何工具、提示词或会话事件。

#### KV Cache effect

互不相干：库的读写从不触及请求前缀。编辑一张活动会话已经选定的卡，会改变那个消费方在下一次组装时渲染的内容，而缓存后果由该消费方自己记录。

## Known Limitations and Deferred Work

- **这里没有导入导出编解码器** —— 记录模型是按 SillyTavern V2/V3 塑形的，`extensions` 保留了编解码器本会丢弃的内容，但编解码器本身是 `@deepseek-ai/dsh-roleplay-character-sillytavern`，一个在这些记录之上的独立 Service Provider 包。
- **删除一张卡不会影响已选择它的会话** —— 会话的选择是已记录的事实，仍然可读；解析到一张已删除卡的消费方必须自行决定如何应对这一缺失。
- **跨越 Remote 边界的记录类型必须放在 `./types`** —— 严格的编解码生成器拒绝只能从包根访问的边界类型，因此 `CharacterCard`、`Lorebook` 及其 id 从 `@deepseek-ai/dsh-roleplay-character/types` 导出，新增的类型也必须放在那里。
- **没有跨记录事务** —— 一次写入只触及一条记录，因此同时保存一张卡和一个 lorebook 的编辑器，可能观察到其中一个落盘而另一个没有。
