# @deepseek-ai/dsh-client-ui-roleplay-session

[English](README.md) | 中文

单个会话角色扮演选择的浏览器一侧：对话视图环中的一个页签，展示这个会话扮演什么，并让人去更改它——角色卡、lorebook、skill（技能）以及指令覆盖。

## 注册

| 注册项 | slot | 声明方 |
|---|---|---|
| `RoleplayPanel` —— 选择页签 | `conversation.view` | `dsh-client-ui-conversation` |

目标 slot 属于另一个包，因此注册通过 `ctx.slots.inject('conversation.view', …)` 进行：apply 顺序不受约束，而业务服务不构成声明屏障。

视图环一次只渲染一个页签，因此打开这个页签期间会替换聊天视图。这是可接受的取舍：会话的 `details` 列是 `kind: 'single'` 且已被 ui-conversation 占用，因此并不存在一个可以放在 transcript（文本记录）旁边的面板位置。

## 状态通道

- **`useProjection('roleplayConfig')`** —— 实时的选择。不订阅任何东西，也不刷新任何东西：在任何地方追加的事件，包括来自已恢复日志或另一个窗口的事件，都通过框架自身的推送路径抵达。
- **组件本地状态** —— 正在编辑的草稿，以及选择器提供的三份目录。投影是权威：当它变化时，草稿重置为它而不是被静默保留，因此外部记录的选择绝不会被陈旧的输入框覆盖。
- **注入的回调** —— 两个库列表与写入动作，来自 `ctx.remote.characterLibrary` 与 `ctx.remote.roleplayConfig`；skill 目录来自载体自身按会话寻址的 `skill.list` RPC，那也是其他每个 skill 界面读取的同一来源。

面板不持有记录，只持有 id：它把列表给它的内容回显出去，宿主在每次写入时逐个对照库解析。浏览器从不向会话日志追加。

## 保存

显式保存。草稿逐字段与实时选择比较，因此未改动的面板不提供保存，而一次保存把整个选择记录为一个事件——不存在部分更新。已记录的更改在该会话的下一次请求上生效。

## Model Experience

没有，因为本包不注册任何工具，也不贡献任何提示词；它所记录的内容通过角色扮演提示词那一行与 skill 注册表抵达模型。

#### KV Cache effect

在这一层互不相干：渲染这个页签不发送任何内容。保存后的选择会改变下一次请求的提示词与 skill 目录，那部分缓存后果属于安装它们的宿主消费方。

## Known Limitations and Deferred Work

- **打开页签会隐藏 transcript** —— 视图环一次只显示一个，也没有空闲的、可叠加的会话作用域列可用。
- **没有角色卡预览** —— 面板给出选定卡的名称，但不渲染它会产生的提示词。查看组装后的文本属于提示词检视界面，而不属于选择器。
- **lorebook 选择没有匹配预览** —— 选定的 lorebook 通过 `@deepseek-ai/dsh-roleplay-prompt` 注入，但面板不展示当前对话会触发哪些条目。
- **没有并发编辑方案** —— 外部更改会重置草稿，因此在另一个窗口保存的那一刻正在编辑的人会丢失已输入的内容。
