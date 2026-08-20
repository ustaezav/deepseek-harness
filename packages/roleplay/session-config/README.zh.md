# @deepseek-ai/dsh-roleplay-session-config

[English](README.md) | 中文

单个会话的角色扮演选择：这个会话扮演哪张角色卡、携带哪些 lorebook 和 skill（技能），以及是否覆盖角色卡自带的指令。每次变更写一条 `roleplay/config` 日志事件，`roleplayConfig` 投影按后写覆盖的方式折叠它们，浏览器通过 Remote 写入。

这个选择放在会话日志里而不是设置或存储里，是因为它对模型可见：它决定系统提示词和模型的 skill 目录，而本仓库的规则是——任何进入模型请求的内容都必须能仅凭日志重建。这也正是会话可回放的原因：把日志读回来，就能复现对话中每一时刻的确切选择。

## 记录模型

| 字段 | 含义 |
| --- | --- |
| `characterId` | 这个会话扮演的角色卡；为 `null` 表示不选卡，使用部署自身的 persona。 |
| `lorebookIds` | 其条目可以注入本会话请求的 lorebook。 |
| `skillNames` | 本会话提升进自己层级并开启模型调用的目录 skill。 |
| `rulesetEnabled` | 通用角色扮演规则集是否作为本会话的完整系统提示词。从未做过选择的会话读出 `true`。 |
| `rulesetOverride` | 为本会话替换内置规则集文本；为 `null` 时保留默认值。 |

写入的是整值快照，而非增量补丁。每次写入都携带完整选择，因此折叠结果就是最后一条负载，任何字段都不需要合并规则。

## 事件：`roleplay/config`

只由本服务的 `set` 写入，绝不由面向模型的工具写入：模型扮演谁是人的决定。仅存于日志——`deriveMessages()` 忽略它，选择改为通过规则集章节、注入的上下文消息与 skill 注册表抵达模型。

## 投影：`roleplayConfig`

在组合了 session-projection seam 时注册；没有该 seam 的无头组合不受影响。`init` 为 `null`，`apply` 取整条负载，`view` 是恒等函数。这是常驻状态：与待办计划不同，新的轮次不会清除它，因为一个选择的寿命长于作出它的那个轮次。

## Remote 方法

- `get(sessionId)` —— 会话当前的选择，或 `null`。
- `set(sessionId, config)` —— 替换整个选择，并原样返回已记录的内容。

`set` 是唯一的追加路径。它拒绝库无法解析的角色卡或 lorebook、重复的 lorebook 或 skill 名，以及不符合 kebab-case 语法的 skill 名。skill 是否在目录中被刻意不做校验：目录随工作区和时间变化，而在作出选择之后被删除的 skill 文件，不应当让已存储的选择变得无法写入。

两个方法都针对活动会话。未驻留的会话无法配置——没有可追加的对象。

## 安装

选定的 skill 在每个步骤边界安装进 agent（智能体）自己的注册表层级。skill 注册表先合并全局层，最后合并 agent 层，因此这里的同名条目会替换部署的条目：部署以「仅用户可用」发布的 skill，在这一个会话中变为模型可见，在其他任何地方仍然仅用户可用。agent 目录无法解析的名字会被记录并跳过。安装挂在 `agent/pre-step` 而不是 `agent/created`，因为解析目录条目会让出执行权，而创建事件是不被等待的 emit，从那里启动的安装可能落在第一次请求之后；挂在步骤边界还意味着会话中途的改动不需要第二个创建时机。

选定的角色卡不在这里安装。`@deepseek-ai/dsh-roleplay-prompt` 消费同一份折叠结果并拥有 persona 分区，因为同一层中一个分区名的两个写入方会在注册时被拒绝，而那个分区归它所有。

## Model Experience

间接体现：通过 `@deepseek-ai/dsh-roleplay-prompt` 用选定角色卡渲染出的 persona 分区，以及本会话 skill 目录随之携带的额外条目。

#### KV Cache effect

变更即失效：新的选择会替换 persona 分区，并可能改变 skill 目录，二者都位于请求靠前的位置，因此变更后的第一次请求无法复用任何前缀。未变的选择不会重新注册任何内容，每个步骤只花费一次比较。

## Known Limitations and Deferred Work

- **lorebook 条目由本行的消费方匹配，而不在这里** —— `lorebookIds` 是可回放选择的一部分；`@deepseek-ai/dsh-roleplay-prompt` 读取同一份折叠结果，并拥有关键词匹配与注入的上下文。
- **不支持对冷会话配置** —— `set` 需要一个活动会话来追加，因此会话必须先恢复，其选择才能改变。
- **skill 提升携带的是目录当时的内容** —— 被提升的条目是上一次安装选择时目录解析出的定义。此后被编辑的 skill 文件，在选择改变之前不会被重新读取。
