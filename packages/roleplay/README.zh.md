# roleplay/ — 角色卡、场景状态与卡片驱动的身份

[English](README.md) | 中文

**角色卡**是一份存储的文档，描述模型所扮演的对象：他是谁、如何说话、角色扮演从什么情境开场，以及开场时的场景。本组包含角色卡库、角色扮演运行过程中累积的持久场景状态，以及把选定角色卡转成 agent（智能体）系统提示词的那一行。

| 包 | 角色 | ctx 键 |
|---|---|---|
| `character/` | 在一个 `roleplay` 存储域之上持久保存角色卡与 lorebook 的库，并提供浏览器编辑器调用的 `@Remote` 方法 | `ctx.characterLibrary` |
| `character-sillytavern/` | Service Provider：SillyTavern V2/V3 角色卡与 world-info 编解码器，以及库页面调用的导入导出 `@Remote` | `ctx.characterCodec` |
| `character-llm/` | 消费方：由人触发的、关于某个角色的辅助模型调用——抽取会提出记忆与卡片改动，另一个独立的 apply 只写入被接受的部分 | `ctx.characterMemoryExtract` |
| `scene/` | `SceneEntry` 记录、`scene/set` 与 `scene/remove` 日志事件、`scene` 投影、`scene_set`／`scene_remove` 工具，以及场景提示词块 | — |
| `session-config/` | `roleplay/config` 日志事件、`roleplayConfig` 投影，以及浏览器写入单个会话选择所用的 `@Remote` | `ctx.roleplayConfig` |
| `prompt/` | 消费方：把会话选定的角色卡渲染为 agent 作用域的 `deployment:persona` 分区 | — |

这样拆分是按数据存放的位置决定的。角色卡是人编写的文档，很少改动且跨会话共享，因此属于持久的非会话存储。场景，以及一个会话扮演哪张卡，都是这一次对话所作的选择：两者都决定告诉模型什么内容——对模型可见，因此进入会话日志。二者都不属于设置：角色卡集合不是单个配置对象，而设置的写入无法回放。

`character-sillytavern/` 是 `character/` Service Definition 之上的 Service Provider，而不属于它：库不应当学习某一种交换格式的字段名，第二种格式会以同一批记录之上的第二个包的形式出现。

`scene/` 拥有整套场景词汇——记录、事件、折叠、工具、提示词块——因为工具与折叠是同一份约定的两半，拆开会把写入方和它的回放规则放进不同的包。开场场景的种子逻辑是它导出而不自行执行的例外：`session-config/` 拥有唯一的 `roleplay/config` 追加路径，因此种子逻辑属于那条路径。

`session-config/` 记录选择，`prompt/` 消费它。二者分开，是因为角色卡渲染成的那个分区有且只有一个写入方，而选择有多个读取方——今天是这里的 skill（技能）提升，之后是 lorebook 注入。

`prompt/` 与 [`preset/persona`](../preset/README.md) 是互斥的两种方案，绝不同时组合。两者都写 `deployment:persona` 分区，而同一层中一个分区名的两个写入方会在注册时被拒绝；角色扮演 preset 组合本组的这一行，因为 `persona` 的文本是必填的加载期配置，没有动态来源。
