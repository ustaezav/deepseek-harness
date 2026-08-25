# 角色扮演

[English](roleplay.md) | 中文

角色扮演子系统让人存储模型所扮演的角色、为每个会话选择其中一个、让这个选择可回放，并让模型追踪它所处的场景。由五个包承载：[`@deepseek-ai/dsh-roleplay-character`](../../packages/roleplay/character) 拥有持久的库，[`@deepseek-ai/dsh-roleplay-character-sillytavern`](../../packages/roleplay/character-sillytavern) 读写社区的交换格式，[`@deepseek-ai/dsh-roleplay-session-config`](../../packages/roleplay/session-config) 拥有单个会话的选择，[`@deepseek-ai/dsh-roleplay-prompt`](../../packages/roleplay/prompt) 把选定的角色卡变成该 agent（智能体）的系统提示词。[`@deepseek-ai/dsh-roleplay-scene`](../../packages/roleplay/scene) 保存运行中的角色扮演所累积的场景状态，以及写入它的工具。

来源：[`packages/roleplay/character/src/types.ts`](../../packages/roleplay/character/src/types.ts)、[`packages/roleplay/session-config/src/types.ts`](../../packages/roleplay/session-config/src/types.ts)、[`packages/roleplay/scene/src/types.ts`](../../packages/roleplay/scene/src/types.ts)

## 各类数据的归处

这个子系统沿着一条线拆分：数据是人编写的，还是一次对话所选择的。

| 数据 | 归处 | 原因 |
|---|---|---|
| 角色卡、lorebook | `roleplay` 存储域 | 很少编写且跨会话共享的文档；是一个集合，不是单个配置对象。 |
| 单个会话的选择 | 会话日志（`roleplay/config`） | 对模型可见——它决定系统提示词与 skill（技能）目录——因此必须能从日志重建。 |
| 实时场景 | 会话日志（`scene/set`、`scene/remove`） | 模型写入的状态，每隔几轮就变化，并决定告诉模型什么内容。 |

这里没有任何东西属于设置：角色卡集合不是单个配置对象，而设置的写入无法回放。

## 库

`ctx.characterLibrary` 把角色卡与 lorebook 存放在一个用 `defineDomain` 声明的 `roleplay` 存储域中，因此 schema 无法在运行时增长。字段名在与 SillyTavern V2/V3 角色卡词汇重合之处一律沿用其命名，且每条记录都携带一个 `extensions` 透传字段，保存库从不解释的 `JsonValue`——因此导入一张外来的卡再导出，不会丢失任何东西。

库拥有两个时间戳。`createdAt` 从已有记录中沿用，`updatedAt` 在写入时打戳，因此调用方既不能给一张卡倒填日期，也不能声称一次它没有做过的编辑；即使宿主时钟回拨，也仍然无法产生一条持久化 schema 拒绝读取的记录。

每个方法都有 `@Remote` 孪生方法，因为编写发生在浏览器中。有两个读取还提供同步形式——`peekCharacter`、`peekLorebook`——供那些必须在 agent 第一次请求之前就位的消费方使用，因为 `agent/created` 是不被等待的 emit，先让出执行权的监听器可能安装得太晚。

## 选择

`ctx.roleplayConfig` 是 `roleplay/config` 的唯一写入方。每个事件携带完整选择——角色卡、lorebook、skill，以及可选的指令覆盖——因此折叠是后写覆盖，任何字段都不需要合并规则。`roleplayConfig` 投影把它提供给读取方；这是常驻状态，与待办计划不同，新的轮次不会清除它。

`set` 对照库当前的状态校验：无人能解析的角色卡或 lorebook 会被拒绝，而不是被回放进一个既无 persona 又无任何解释的会话。skill 是否在目录中被刻意不做校验，因为目录随工作区和时间变化，而在作出选择之后被删除的 skill 文件，不应当让已存储的选择变得无法写入；只强制 kebab-case 名称语法。两个方法都针对活动会话——否则没有可追加的对象。

## 场景

`dsh-roleplay-scene` 拥有角色扮演所累积的常驻状态：谁在场、在哪、穿什么。采用逐条目的两个事件而非一个快照——`scene/set` 携带一个完整条目，`scene/remove` 丢弃一个——因为场景是一次编辑一个对象的，而整表替换会让模型在每次调用时重发每一个未变的条目。`scene` 投影按日志 `seq` 折叠这个序列，这正是让回放与实时状态一致的原因。

`scene_set` 与 `scene_remove` 是模型自己的写入方。`type` 是可合并扩展的词汇：描述列出常见取值，而工具接受任何非空字符串，因此据其分支的消费方需要一个有文档说明的默认分支。`maxEntries` 限定常驻状态，超限时明确失败并指明上限，而不是丢弃条目；已满的场景仍然可以更新它已持有的条目。两个工具都拒绝模型写入文本中的 `{{`，因为提示词注册表严格插值变量引用，而日志的寿命长于写下它的那个组合。

在 `sceneInPrompt: true` 时，每个 agent 还会获得一个 order 为 1 的 `roleplay:scene` 分区，紧跟在 persona 之后。它的文本是一个在每次组装时求值的提供方，因此场景变化无需重新注册就能落在下一次请求上——同时也从那个位置起使前缀复用失效，这是模型读回自己场景的代价。

### 为角色卡的开场场景写入种子

第一次选择一张卡时，会在记录该选择的同一条追加路径上，把该卡的 `initialScene` 作为真实的 `scene/set` 事件写入。三个条件——该卡有开场场景、折叠后的场景为空，且没有更早的 `roleplay/config` 指定过角色——全部从日志而非内存读取，因此两次选择之间的进程重启不会重复写入种子。之后再切换角色卡不会写入任何种子，因此模型构建起来的场景绝不会被静默替换；重新写入种子是刻意的用户动作，并会先说明它将覆盖什么。

## 安装

三个消费方读取同一份折叠结果，各自拥有一处注册：

- **persona 分区。** `dsh-roleplay-prompt` 把渲染后的角色卡注册为 agent 作用域的 `deployment:persona` 分区。它在 `agent/created` 上同步安装，并在 `agent/pre-step` 上重新解析，即紧接在必须携带变更后提示词的那次请求之前的步骤边界。这一行与 `@deepseek-ai/dsh-persona` 是互斥的两种方案，绝不同时组合：两者都写那个分区名，而同一层中的两个写入方会在注册时被拒绝。
- **lorebook 上下文。** `dsh-roleplay-prompt` 还注册一个 order 为 50 的 `roleplay:lore` 上下文，其文本在每次组装时从最近 `scanDepth` 条消息解析而来。它为每个 agent 注册，在没有选择 lorebook 时解析为空——空的上下文不贡献任何内容，因此这样的会话，其请求与没有这一行时一致，而会话中途选定的 lorebook 仍然会在下一次请求就开始注入。
- **skill。** `dsh-roleplay-session-config` 把每个选定的 skill 提升进 agent 自己的注册表层级并开启模型调用。skill 注册表先合并全局层，最后合并 agent 层，因此部署以「仅用户可用」发布的 skill，在那一个会话中变为模型可见，在其他任何地方仍然仅用户可用。

两者都通过一个同时携带消费方 inject 面*与*该 agent 作用域键的 context 注册，因为每个注册表都把贡献归档进 `scopeOf(ctx)`，而挂载 context 与 `agent.ctx` 都不同时具备两者。

### lorebook 关键词注入

当某个条目的关键词出现在最近 `scanDepth` 条消息的文本中时，该条目就会注入。`word` 模式要求关键词独立成词，这正是让 `art` 不匹配 `Bartholomew` 的原因；它由 Unicode 字母与数字类定义，因此不用空格书写的文字永远无法满足它，中文或日文的 lorebook 改选 `substring`。没有一种模式同时适用两者，因此这个选择是必填配置而不是默认值。

只扫描 `text` 内容：推理（reasoning）是模型自己的草稿，而工具结果是机器输出，其偶然出现的词汇会触发无人提及的 lore。

`maxInjectedEntries` 与 `maxInjectedChars` 让组装失败而不是裁剪到合规，并指明上限、突破它的数量以及涉及的 lorebook。截断会让模型自相矛盾于它自己的世界，而 transcript（文本记录）中没有任何东西能解释原因；提高上限或收紧关键词才是人可以采取的行动。

只要命中集合发生变化，注入就会从快照位置起使前缀复用失效。这是机制在正常工作而不是缺陷——一个永不变化的集合本该做成静态分区。

## 交换

`ctx.characterCodec` 读写 SillyTavern V2/V3 角色卡格式与 world-info lorebook 格式，可以是 JSON，也可以是把角色卡放在 `chara`（V2）或 `ccv3`（V3）文本块中的 PNG。它是库 Service Definition 之上的 Service Provider，且是独立的包，因为库不应当学习某一种交换格式的字段名。

映射近乎恒等——库记录就是按 V2/V3 字段集命名的——因此有意思的是其余部分。本框架未建模的 `data` 成员被原样保留，并在它原来的位置重新发出；`data.extensions` 成员原样透传；源 spec 被记住，因此 V3 卡以 V3 离开。正是这种透传，让「不丢数据」成为往返测试能够证明的属性，而不是一句声明。

唯一反向传递的字段是 `initialScene`，SillyTavern 没有对应物。它搭载在 `extensions.dsh_roleplay.initialScene` 中，依赖的正是本编解码器在另一个方向上所依赖的同一条未知成员惯例，因此一张卡可以造访别的编辑器，再带着开场场景回来。

标识在本框架导出该卡时来自卡本身，否则来自它的名称，因此重新导入一份被编辑过的导出会更新那条记录，而导入别人同名的卡会新增一条。

## 浏览器界面

[`@deepseek-ai/dsh-client-ui-roleplay-library`](../../packages/client/ui-roleplay-library) 在从侧边栏底部打开的整屏页面中编写记录，也是导入角色卡或 world-info 文件、导出已存储记录的地方；字节以 base64 编码跨越 Remote 边界，因为协议是 JSON。[`@deepseek-ai/dsh-client-ui-roleplay-session`](../../packages/client/ui-roleplay-session) 在一个 `conversation.view` 页签中作出选择；它通过 `useProjection('roleplayConfig')` 读取实时值并通过 Remote 写入，因此浏览器从不向会话日志追加。

[`@deepseek-ai/dsh-client-ui-roleplay-scene`](../../packages/client/ui-roleplay-scene) 在第二个视图页签中基于 `useProjection('scene')` 展示场景，并在 transcript 中每次已记录的变化处放一个徽标。徽标的 Definition 按事件自己的 `seq` 为每个 Context 取键，因此变化三次的对象产生三行，而不是静默改写远在上方的某一行；它展示的每一项事实都来自它所匹配的事件，这正是让回放的 transcript 与实时的完全一致的原因。

库还会把角色卡固定到 `sidebar.sections`——那是 `ui-sidebar` 为本功能以及此后任何功能声明的通用常驻 section 空位。被固定的一行会在当前会话中出演该角色卡，写入前先读取整份选择，因此一次点击只改变角色卡，别无其他。固定集合是浏览器偏好——它不改变任何请求，也不向任何日志追加内容，因此既不在会话日志中，也不在存储域中。

[`@deepseek-ai/dsh-client-ui-roleplay-compose`](../../packages/client/ui-roleplay-compose) 开启助手正文变体：它以 `roleplay` 回答 chat 视图关于 `chatProseMode` 的可选询问，Markdown renderer 随即把带引号的对白包进自己的 span，并让 `**strong**` 与 `*emphasis*` 采用动作色调。装饰是在行内渲染遍历中查找的，而非写进语法，因此流式一侧、落定一侧与纯文本投影不会彼此漂移；把该插件组合出去后，每条消息的渲染与从未发布过该模式的部署逐字节一致。

## 边界与限制

- 关键词匹配只有朴素关键词：没有正则关键词、没有次级关键词、没有触发概率、没有让注入的 lore 再触发更多 lore 的递归扫描，也没有分组权重。导入的条目在 `extensions` 中保留这些字段，但它们被忽略。
- V3 卡内嵌的 `character_book` 在导入时成为库中的 lorebook，卡片记录它是哪一本，因此其条目可被会话选择。导出会把库中的副本写回卡片；该 lorebook 被删除后，导出退回卡片进来时携带的那份副本。
- 一次只导入一个文件：对一个文件夹的部分失败会让库停在没人要的状态。
- 会话选定某张卡后该卡被删除，会让那个会话回到部署 persona 并给出警告，而不是因为有人移除了一条记录就让这一轮失败。
- `{{char}}` 与 `{{user}}` 宏由渲染器展开；其他任何 `{{…}}` 组都抵达提示词注册表，注册表在遇到未知引用时抛出。
- `{{user}}` 是每个组合唯一的配置名称，因此服务多人的部署会为所有人渲染同一个名字。
- 选择只能在活动会话上更改，而角色扮演视图页签在打开期间会替换聊天视图，因为会话的 `details` 列是单占用的且已被占用。
- 除重新写入种子外，场景面板是只读的：人无法编辑或移除模型写入的条目，因为场景是模型的工作状态，而人工编辑需要它自己的事件和自己的权威归属说明。
- `maxEntries` 限定的是条目数而不是 token 数，因此当描述长度差异很大时，关心提示词成本的部署限制的是错误的量。
- 徽标显示的是一次变化写入后的状态，而不是与旧值的差异，因为负载中只有新值，而这正是让回放诚实的原因。
- 固定的角色只应用于当前会话：没有打开的会话时该行不写入任何内容，因为侧边栏没有通知界面，也没有可写入的对象。
- 正文装饰按部署生效而非按会话生效：把 `ui-roleplay-compose` 组合进来会装饰每个会话的助手消息，包括不扮演任何角色卡的会话。
- 对白在单个块内匹配，且只识别直双引号或 CJK 直角引号，因此在 `**…**` 内部开启的引号、弯引号，以及跨两个段落的引号都保持为普通文本。

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.zh.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxcharactercodec--characterinterchangeservice"></a>

### `ctx.characterCodec` — `CharacterInterchangeService`

The SillyTavern interchange service: the browser's import and export verbs over the shared codec and the character library.

```ts cordis-catalog
/**
 * Import one character card from a JSON or PNG payload and store it.
 *
 * The stored identity comes from the card itself when this harness exported
 * it, and otherwise from its name, so re-importing a card this library
 * already holds updates that record while importing a foreign card of the
 * same name adds a second one.
 * @param base64 - the file's bytes, base64-encoded.
 * @param format - which of the two file kinds the payload is.
 * @returns the stored card.
 */
@Remote('importCard') async importCard(base64: string, format: CardExportFormat): Promise<CharacterCard>

/**
 * Write one stored card out.
 * @param id - the card's identity.
 * @param format - `json` for any card; `png` only for a card with a PNG avatar.
 * @returns the file for the browser to save.
 */
@Remote('exportCard') exportCard(id: CharacterId, format: CardExportFormat): ExportedFile

/**
 * Import one world-info lorebook and store it.
 * @param base64 - the file's bytes, base64-encoded.
 * @param name - the display name to store it under; the format carries none.
 * @returns the stored lorebook.
 */
@Remote('importLorebook') async importLorebook(base64: string, name: string): Promise<Lorebook>

/**
 * Write one stored lorebook out.
 * @param id - the lorebook's identity.
 * @returns the file for the browser to save.
 */
@Remote('exportLorebook') exportLorebook(id: LorebookId): ExportedFile
```

Source: [`packages/roleplay/character-sillytavern/src/index.ts`](../../packages/roleplay/character-sillytavern/src/index.ts)

<a id="ctxcharacterlibrary--characterlibrarystore"></a>

### `ctx.characterLibrary` — `CharacterLibraryStore`

Storage-domain library of character cards, lorebooks, and character memories. It owns the three record sets and offers only CRUD over them; every roleplay behaviour built on a card lives in a consumer package.

```ts cordis-catalog
/**
 * Every stored character card, ordered by name then id so a library listing
 * is stable across processes.
 * @returns the whole card set.
 */
@Remote('listCharacters') listCharacters(): Promise<CharacterCard[]>

/**
 * Read one character card.
 * @param id - the card's identity.
 * @returns the card, or `null` when no card carries that id.
 */
@Remote('getCharacter') getCharacter(id: CharacterId): Promise<CharacterCard | null>

/**
 * Read one character card without yielding. The durable table is already
 * resident once the domain is open, so this is the same read {@link
 * CharacterLibraryStore.getCharacter} performs.
 *
 * It exists because `agent/created` is an unawaited emit: a listener that
 * awaits a promise installs its contribution AFTER the driver may already
 * have assembled the first prompt. A consumer that must be in place before
 * the first request reads through here instead.
 * @param id - the card's identity.
 * @returns the card, or `null` when no card carries that id.
 */
peekCharacter(id: CharacterId): CharacterCard | null

/**
 * Create or replace one character card. `createdAt` is preserved from any
 * existing record and `updatedAt` is stamped here, so a caller can neither
 * backdate a card nor claim an edit it did not make.
 * @param input - the whole card as the author supplies it, without timestamps.
 * @returns the stored card, including both timestamps.
 */
@Remote('putCharacter') async putCharacter(input: CharacterCardInput): Promise<CharacterCard>

/**
 * Overlay whitelisted fields on one stored card atomically, and report what
 * the write superseded.
 *
 * In-process only, with no `@Remote` twin: it exists so the memory-extraction
 * apply path can write a card edit without widening what a browser may set.
 *
 * It routes through `KvTable.update` rather than
 * {@link CharacterLibraryStore.putCharacter}, whose read-then-write cannot
 * be atomic. `update` runs its function against the value current at its own
 * slot on the domain's write chain, which fixes three things together: two
 * concurrent edits to one popular card no longer lose one; the returned
 * `superseded` value is the one this write actually replaced, so an audit
 * record built from it cannot name text that was already stale; and a write
 * racing a {@link CharacterLibraryStore.deleteCharacter} fails with
 * `missing-key` instead of resurrecting the card under a fresh timestamp.
 * @param id - the card's identity.
 * @param fields - the whitelisted fields to write; an absent field is untouched.
 * @returns the stored card, the value this write superseded, and which of the
 * supplied fields actually differed from it.
 * @throws DomainError `missing-key` when no card carries that id.
 */
async updateCharacterFields( id: CharacterId, fields: Readonly<Partial<Record<EditableCardField, string>>>, ): Promise<CharacterFieldUpdate>

/**
 * Delete one character card and the memories it owns. A session that already
 * selected the card keeps its logged selection; this removes only the
 * library records.
 *
 * The card is removed FIRST and the memories after. Each delete is its own
 * job on the domain's write chain and nothing locks the span from reading
 * the memory set to finishing the loop, so a concurrent `putMemory` can
 * escape the sweep and a mid-cascade failure can leave part of it standing.
 * Removing the card first makes both harmless: every surviving memory names
 * a card nothing resolves, so injection skips it and no listing reaches it.
 * The reverse order fails worse — a still-selectable character that has
 * silently lost half its history is a state no surface can explain.
 *
 * Memory deletion is therefore best-effort and NOT transactional: a stray
 * memory naming a deleted card is unreachable rather than incorrect, and a
 * re-run of this call finishes the sweep.
 * @param id - the card's identity.
 * @returns `true` when a card record existed, `false` when it was already absent.
 */
@Remote('deleteCharacter') async deleteCharacter(id: CharacterId): Promise<boolean>

/**
 * Every memory one character owns, in a stable order across processes.
 * @param characterId - the owning card's identity.
 * @returns the character's memories, oldest first.
 */
@Remote('listMemories') listMemories(characterId: CharacterId): Promise<CharacterMemory[]>

/**
 * Every memory one character owns, without yielding, for the same reason
 * {@link CharacterLibraryStore.peekCharacter} exists: the injection path
 * reads it inside a synchronous append that must finish every throwing
 * expression before its first `session.append`.
 *
 * The order is `createdAt` ascending, then `id` lexicographically. A
 * {@link MemoryId} carries no time component, so two memories stamped in the
 * same millisecond order deterministically but NOT chronologically — the
 * tiebreak is stable across processes and across replays, which is what a
 * pinned block needs, and it is not a claim about which was written first.
 * @param characterId - the owning card's identity.
 * @returns the character's memories, oldest first.
 */
peekMemories(characterId: CharacterId): CharacterMemory[]

/**
 * Create or replace one memory. `createdAt` is preserved from any existing
 * record and stamped here otherwise, so a caller can neither backdate a
 * memory nor claim one it did not write.
 * @param input - the whole memory as the apply path supplies it, without `createdAt`.
 * @returns the stored memory, including its stamp.
 */
@Remote('putMemory') async putMemory(input: CharacterMemoryInput): Promise<CharacterMemory>

/**
 * Delete one memory permanently. There is no soft-delete and no restore.
 * @param id - the memory's identity.
 * @returns `true` when a record existed, `false` when it was already absent.
 */
@Remote('deleteMemory') deleteMemory(id: MemoryId): Promise<boolean>

/**
 * Every stored lorebook, ordered by name then id.
 * @returns the whole lorebook set.
 */
@Remote('listLorebooks') listLorebooks(): Promise<Lorebook[]>

/**
 * Read one lorebook.
 * @param id - the lorebook's identity.
 * @returns the lorebook, or `null` when no lorebook carries that id.
 */
@Remote('getLorebook') getLorebook(id: LorebookId): Promise<Lorebook | null>

/**
 * Read one lorebook without yielding, for the same reason {@link
 * CharacterLibraryStore.peekCharacter} exists.
 * @param id - the lorebook's identity.
 * @returns the lorebook, or `null` when no lorebook carries that id.
 */
peekLorebook(id: LorebookId): Lorebook | null

/**
 * Create or replace one lorebook, entries included.
 * @param lorebook - the whole lorebook record.
 * @returns the stored lorebook.
 */
@Remote('putLorebook') async putLorebook(lorebook: Lorebook): Promise<Lorebook>

/**
 * Delete one lorebook.
 * @param id - the lorebook's identity.
 * @returns `true` when a record existed, `false` when it was already absent.
 */
@Remote('deleteLorebook') deleteLorebook(id: LorebookId): Promise<boolean>
```

Source: [`packages/roleplay/character/src/index.ts`](../../packages/roleplay/character/src/index.ts)

<a id="ctxcharactermemoryextract--charactermemoryextractservice"></a>

### `ctx.characterMemoryExtract` — `CharacterMemoryExtractService`

One user-triggered extraction path over the live session and the character library: propose, then write the parts a person accepted.

```ts cordis-catalog
/**
 * Condense this session's current character span into a proposal.
 *
 * Writes NOTHING to the library. The only thing it appends to the session is
 * the log-only `roleplay/memory-request` record of the request it is about
 * to dispatch, appended BEFORE the dispatch so a failed call still leaves the
 * request reconstructable.
 * @param session - the live session, resolved from the caller's session id.
 * @returns the validated proposal, carrying the character it is about.
 * @throws Error when the session plays no card, the span holds no reply to
 * summarize, no route resolves, or the model reply does not validate.
 */
@Remote('propose') async propose(session: Session): Promise<MemoryProposal>

/**
 * Write exactly the parts of one proposal a person accepted.
 *
 * All-or-nothing on validation: a mismatched character or a field outside the
 * whitelist rejects the whole call rather than applying the rest, so the
 * gate's checkbox state and the library's state cannot diverge.
 * @param session - the live session, resolved from the caller's session id.
 * @param accepted - the character the proposal was about and the checked parts.
 * @returns what was written.
 * @throws Error when the accepted character is not the session's current
 * selection, a card edit names a field outside the whitelist, or a retry
 * cannot reconstruct an audit record's prior text.
 * @throws DomainError `missing-key` when the card was deleted since the proposal.
 */
@Remote('apply') async apply(session: Session, accepted: AcceptedProposal): Promise<AppliedProposal>
```

Types: [Session](session.zh.md)

Source: [`packages/roleplay/character-llm/src/index.ts`](../../packages/roleplay/character-llm/src/index.ts)

<a id="ctxcharacteropeningcompose--characteropeningcomposeservice"></a>

### `ctx.characterOpeningCompose` — `CharacterOpeningComposeService`

One user-triggered composition path over the character library: build an opening, return it, and leave every durable surface as it was.

```ts cordis-catalog
/**
 * Compose one opening for a card the person has chosen but not yet recorded.
 *
 * The character is a parameter rather than a read of the session's
 * selection: the whole point is to compose before anything is recorded, so
 * at this moment the session names no card.
 * @param session - the live session, resolved from the caller's session id.
 * @param characterId - the card the opening is for.
 * @param instruction - what the person asked the opening to be, when they asked for anything.
 * @returns the composed opening, carrying its character and the route that produced it.
 * @throws Error when the session already holds a turn, the card is not in the
 * library, the instruction exceeds its ceiling, no route resolves, or the
 * model reply does not validate.
 */
@Remote('compose') async compose(session: Session, characterId: string, instruction?: string): Promise<SessionOpening>
```

Types: [Session](session.zh.md)

Source: [`packages/roleplay/character-llm/src/opening.ts`](../../packages/roleplay/character-llm/src/opening.ts)

<a id="ctxroleplayconfig--roleplaysessionconfigservice"></a>

### `ctx.roleplayConfig` — `RoleplaySessionConfigService`

The per-session roleplay selection service. It owns the `roleplay/config` append path, the `roleplayConfig` projection, the greeting a first card selection speaks, and the installation of the selected skills into each agent's own registry layer.

```ts cordis-catalog
/**
 * Read one session's current selection.
 * @param session - the live session, resolved from the caller's session id.
 * @returns the selection, or `null` when the session has never made one.
 */
@Remote('get') get(session: Session): RoleplayConfig | null

/**
 * Replace one session's whole selection. Referenced cards and lorebooks
 * must exist in the library now: a selection naming a record nobody can
 * resolve would replay into a session with no persona and no explanation.
 *
 * The change takes effect on the session's next request — the persona
 * consumer re-resolves on this event, and the skill layer is read at each
 * step boundary.
 *
 * An opening may be supplied for a selection that changes the character. It
 * replaces the card's `first_mes` and `initialScene` outright rather than
 * merging with either, and it is consumed here rather than stored: a
 * selection is standing state and an opening happens once. Supplying one for
 * a selection that cannot open anything is rejected rather than ignored, so
 * a greeting a person waited for is never silently discarded.
 * @param session - the live session, resolved from the caller's session id.
 * @param config - the whole replacement selection.
 * @param opening - the opening to record instead of the card's own, when the person chose one.
 * @returns the selection exactly as recorded.
 */
@Remote('set') set(session: Session, config: RoleplayConfig, opening?: SessionOpening): RoleplayConfig

/**
 * The memory-injection ceilings this deployment configured.
 *
 * The FIRST Remote in this repository to read a plugin `Config` field out to
 * the browser, and it is a decision rather than a precedent to cite: the
 * lorebook path has identically shaped ceilings with no browser readout, and
 * `get` returns session-scoped selection data, not plugin config.
 *
 * It exists because breaching a ceiling fails the WHOLE selection rather than
 * trimming to fit, and a hard failure is only defensible if the person could
 * see it coming. The alternative — relying on the failure message alone — is
 * reactive: the number is learned by hitting the wall. The library page shows
 * a character's count against these values instead of hardcoding numbers that
 * live in `cordis.yml`, which would be the hardcoded-tunable failure wearing
 * a different costume.
 * @returns both configured ceilings.
 */
@Remote('memoryCeilings') memoryCeilings(): { maxInjectedMemories: number; maxInjectedChars: number }

/**
 * The opening scene the session's selected card carries.
 *
 * Read-only, and the preview side of {@link RoleplaySessionConfigService.reseedScene}:
 * a surface offering to re-seed compares these entries against the live
 * scene to say what re-seeding would overwrite, before asking for it.
 * @param session - the live session, resolved from the caller's session id.
 * @returns the card's opening entries in card order; empty when no card is selected.
 */
@Remote('openingScene') openingScene(session: Session): SceneEntry[]

/**
 * Write the selected card's opening scene again, over whatever the scene
 * currently holds.
 *
 * The automatic seeding on a first selection is deliberately
 * non-destructive, so this is the only way back to a card's opening state
 * once a session has a scene. It replaces an entry the card names and
 * leaves every other entry standing; the caller is responsible for saying
 * what that overwrites before asking for it.
 * @param session - the live session, resolved from the caller's session id.
 * @returns the entries written, in card order.
 */
@Remote('reseedScene') reseedScene(session: Session): SceneEntry[]
```

Types: [Session](session.zh.md)

Source: [`packages/roleplay/session-config/src/index.ts`](../../packages/roleplay/session-config/src/index.ts)
<!-- END GENERATED cordis-surface -->
