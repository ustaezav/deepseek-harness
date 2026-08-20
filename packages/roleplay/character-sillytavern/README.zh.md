# @deepseek-ai/dsh-roleplay-character-sillytavern

[English](README.md) | 中文

读写角色扮演社区已经在用的格式：SillyTavern V2 与 V3 角色卡，可以是 JSON，也可以是把角色卡放在文本块中的 PNG；以及 JSON 形式的 world-info lorebook。

编解码器是纯函数——传入文档与字节，得到记录，再反向转回——因此它唯一实质的主张无需运行中的库即可验证。这个主张是：一张卡能完好地走完一个来回：一个本框架从未听说过的字段传进去，同一个字段又从原来的位置传出来。

## 什么能完整往返，以及如何往返

每张卡都是一个信封（`spec`、`spec_version`、`data`），包裹着一组本框架几乎完全建模的字段，因为库自身的记录就是按它命名的。因此映射近乎恒等，真正有意思的是其余部分的去向：

| 文档中 | 库记录中 |
| --- | --- |
| 已建模的 `data` 字段 | 同名的记录字段 |
| 其他任何 `data` 成员 | `extensions.dsh_roleplay.unmapped`，原样保留 |
| `data.extensions` 成员 | `extensions`，原样保留 |
| `spec` 与 `spec_version` | `extensions.dsh_roleplay`，因此导出时重新发出同一个 spec |
| `data.character_book` | 库中的一本 lorebook，外加指名它的 `extensions.dsh_roleplay.lorebookId` |

导出精确地逆转每一行。以 V3 进来的卡，会以 V3 离开，其 `character_book`、`assets` 与 `nickname` 回到 `data` 顶层；在本框架中编写的卡以 V2 离开，那是每个读取方都能理解的 spec。

`initialScene` 是唯一反向传递的字段：SillyTavern 没有对应物，因此导出把它写在 `extensions.dsh_roleplay.initialScene` 下。这个生态中的每个工具都原样携带未知的 `extensions` 成员——这条惯例正是本编解码器在另一个方向上所依赖的——因此一张卡可以造访别的编辑器，再带着完整的开场场景回来。外来的卡没有这个键，导入时开场场景为空。

## 内嵌的 lorebook

一张卡可以用 `data.character_book` 携带自己的 lorebook，它的 `entries` 是数组，而不是独立 world-info 文件所用的以下标为键的对象。导入把它存为一本普通的库中 lorebook，并把它的标识写到卡上，这正是让其条目可被会话选择的原因；lorebook 标识沿用与卡相同的空闲标识走查，因此回家的卡会更新自己那本书，而不是再添一本。

导出把库中那本 lorebook 的副本写回 `data.character_book`，因此导入后被编辑过的书会以库中持有的状态离开。链接的 lorebook 已被删除的卡，仍然导出它进来时携带的那份副本，它保存在 `unmapped` 中——另一种做法会从一张明明有书的卡上悄悄丢掉那本书。

## 标识

这些格式不携带库的标识。因此 `parseCard` 接收一个 `mintId` 回调，且仅在文档没有标识时才调用它，于是本库导出的卡回到它自己的记录，而外来的卡取得一个由其名称派生的新标识。这正是为什么重新导入一份被编辑过的导出是更新而非重复，而导入别人同名的卡是新增一行而非覆盖。

## PNG 角色卡

PNG 角色卡是一张普通图片，其角色卡 JSON 以 base64 编码搭载在 `tEXt` 块中——V2 用 `chara`，V3 用 `ccv3`。导入会把整个文件保留为该卡的头像，因此导入的卡看上去仍是它本来的样子，之后也能重新写回 PNG。导出会替换任何已有的角色卡块而不是再加一个，并把它插在 `IEND` 之前。

没有 PNG 头像的卡无法以这种方式导出。它会明确失败并提示改用 JSON 导出，而不是被塞给一张本框架编造的肖像。

块处理使用 `png-chunks-extract`、`png-chunks-encode` 与 `png-chunk-text`。它们体量小且有人维护，自己实现意味着白白拥有一份 CRC 实现及其测试。

## World info

独立的 world-info 导出是 `{ entries: { "0": …, "1": … } }`——一个以十进制下标为键的对象，不是数组，也不同于卡内嵌的 `character_book.entries`，后者在 V2 规范中声明为数组。条目按 `insertion_order` 读取，再按数字下标，这与该格式自身读取方采用的顺序一致；每个条目回到它进来时的下标。导入时 `enable` 与 `enabled` 都接受，因为来自任一界面的导出最终都落到同一个读取方。

## 失败

每一次拒绝都指明错在哪里，并且什么都不导入：原样引述无法识别的 `spec` 值、`data` 不是对象、卡没有名称、负载不是 base64 或不是 JSON、PNG 没有角色卡块，以及 world info 的 `entries` 不是以下标为键的对象。

## Model Experience

没有，因为本包不注册任何工具，也不贡献任何提示词；导入的卡只有在会话选择它之后，才通过角色扮演提示词那一行抵达模型。

#### KV Cache effect

互不相干：导入或导出不向模型发送任何内容。会话之后选择的卡会改变该会话的 persona，那部分缓存后果属于提示词消费方。

## Known Limitations and Deferred Work

- **fixture（测试前置数据）是按已发布规范构造的，不是取自真实导出。** 它们覆盖的是规范记载的形态；某个工具写出规范未描述的内容，则不在覆盖范围内。
- **一张卡只链接一本内嵌 lorebook，不能链接多本。** 该格式只命名一个 `character_book`，因此导入存的、卡片记录的就是这一本；一张卡无法携带第二本书，也不提供把卡链接到单独导入的 lorebook。
- **V1 卡被拒绝。** 没有 `spec` 字段的卡不会被读取；失败信息会指明支持哪些 spec。
- **不支持批量导入。** 一次一个文件，因为对一个文件夹的部分失败会让库停在没人要的状态。
- **PNG 导出需要 PNG 头像。** 头像是 JPEG data URI 的卡只能导出为 JSON。
