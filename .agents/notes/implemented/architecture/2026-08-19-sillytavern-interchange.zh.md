# Agent Note: SillyTavern 角色卡与 world-info 交换

Status: implemented

[English](2026-08-19-sillytavern-interchange.md) | 中文

## 问题

一个谁也没法把已有角色导入进去的角色卡库，是没人会用的库。社区的角色以 SillyTavern V2 与 V3 卡的形式存在——JSON，或者把卡放在文本块里的 PNG——而它的 lore 以 world-info JSON 的形式存在。读这些格式很容易；难的是*读它们而不悄悄丢掉半个文件*，因为两份规范都是可扩展的，而每一张真实的卡都带着本框架从未听说过的字段。

## 决定

`@deepseek-ai/dsh-roleplay-character-sillytavern` 是库 Service Definition 之上的 Service Provider：一个纯编解码器，加上浏览器调用的 `@Remote` 动作。库不知道这种格式存在，因此第二种格式之后会以同一批记录之上的第二个包出现，而不是存储内部的又一个分支。

**所有未建模的内容都被保留，且留在它原来的位置。** 框架没有映射的 `data` 成员进入 `extensions.dsh_roleplay.unmapped`；`data.extensions` 成员原样透传；源 `spec` 与 `spec_version` 被记住，因此一张 V3 卡以 V3 离开，其 `character_book`、`assets` 与 `nickname` 回到 `data` 顶层。逐字段断言在静默丢弃未知数据时仍然会通过，因此每个测试都以与文档本身的往返比对收尾——正是这一点让「不丢数据」成为一条属性而不是一句声明。

**`initialScene` 借同一条惯例反向传递。** SillyTavern 没有对应物，因此导出把它写在 `extensions.dsh_roleplay.initialScene` 下。这个生态中的每个工具都原样携带未知的 `extensions` 成员——正是本编解码器在另一个方向上所依赖的——因此一张卡可以造访别的编辑器，再带着开场场景回来。外来的卡没有这个键，导入时开场场景为空。

**标识由回调解析，而不是由参数传入。** 这些格式不携带标识，因此 `parseCard(document, mintId)` 仅在文档没有已存储 id 时才调用 `mintId(name)`。本库导出的卡回到它自己的记录；外来的卡取得一个由其名称派生的空闲标识，沿着 `stem`、`stem-2`、`stem-3` 越过任何已存储的名字。因此重新导入一份被编辑过的导出是更新，而导入别人同名的卡是新增一行——绝不会静默覆盖没人要求替换的成果。

**这些 Remote 位于本包自己的服务上，而不是 `ctx.characterLibrary` 上。** 计划把它们放在库服务上；那会颠倒依赖方向，因为编解码器必须知道什么是角色卡，而库不应当知道什么是格式。

**PNG 处理使用三个小依赖。** `png-chunks-extract`、`png-chunks-encode` 与 `png-chunk-text` 都有人维护且为 MIT，自己实现意味着白白拥有一份 CRC 实现及其测试。它们是 CommonJS 且不自带类型，因此本包携带环境声明，精确说明它所调用的接口。

**字节以 base64 编码跨越协议。** Typert 边界是 JSON，无法携带字节数组。浏览器对选定文件编码、对导出解码，所用的辅助函数现在与 `writeClipboard` 一同位于 `dsh-client-ui-primitives`——那是不依赖 Cordis 的浏览器副作用的既有归处。

## 曾考虑的替代方案

**把未知字段归一进一个扁平的 `extensions` 袋子。** 否决：那样导出就再也分不清某个成员来自 `data.extensions` 还是来自 `data` 顶层，于是一次往返会在保留取值的同时挪动字段。改为让两者保持可区分。

**一律导出 V2**，即每个读取方都能理解的规范。对导入的卡否决：一张 V3 卡回来时，`character_book` 与 `assets` 会被埋在 `extensions` 里，这在内容上无损，但对下一个 V3 读取方而言形态是错的。在这里编写的卡仍然以 V2 离开，因为它们没有别的规范可以声称。

**用 `crypto.randomUUID` 生成标识**，像库页面为人创建的记录所做的那样。否决：由名称派生的标识让存储键可读，也让「同一张卡两次」的情形可见，而唯一性递进已经覆盖了 UUID 想要回避的冲突。

**在库页面上做拖放目标。** 否决：角色卡与 world-info 文件都是 `.json`，因此拖放必须猜测它属于哪个页签。文件选择器在构造上就已指明页签。

**把 V3 卡内嵌的 `character_book` 读成库中的 lorebook。** 在此推迟，其后已经落地：[卡内嵌的 lorebook 成为库中的记录](2026-08-19-card-embedded-lorebook-import.md)拥有那个决定，包括本笔记所缺的标识与卡到书的关联。

## 影响

一次导入一个文件。对一个文件夹的部分失败会让库停在没人要的状态，而这里没有任何东西能回滚。

PNG 导出需要 PNG 头像。没有头像的卡会明确失败并被提示改用 JSON 导出，而不是被塞给一张本框架编造的肖像——这与场景重新写入种子所遵循的纪律一致。

fixture（测试前置数据）是按已发布的 V2 与 V3 规范构造的，而不是取自真实导出。它们覆盖规范记载的形态；某个工具写出规范未描述的内容则不在覆盖范围内，而本次工作的风险评估把真实导出称为权威。这个缺口是真实存在的，并已记入本包的限制说明。

## 测试

`packages/roleplay/character-sillytavern/tests/codec.spec.ts` 用四份 fixture 驱动这些纯函数，并让每个用例都以往返比对收尾。`interchange.spec.ts` 在真实存储上的真实库之上驱动这些 Remote，因为导入落在哪个标识下是库的属性而不是编解码器的属性。`packages/client/ui-roleplay-library/tests/library-page.client.spec.tsx` 覆盖选择器依据文件名判定 `json` 还是 `png`、lorebook 从文件名取名、被拒绝的导入原样说出宿主给出的原因，以及仅对带头像的行提供 PNG 导出。

## 相关

- [Roleplay scene state](2026-08-18-roleplay-scene-state.md) 拥有 `initialScene`，那是本编解码器不得不为其发明一个归处的唯一字段。
