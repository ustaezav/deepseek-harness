# Agent Note: Host 自行开启的一个 turn 应让其会话浮现

Status: implemented

[English](2026-08-24-host-opened-turn-surfaces-session.md) | 中文

## Problem

只要会话日志中还没有 `turn/start`，Host 就称该会话为 blank（空白）；会话列表隐藏 blank 会话，因此一个未被触碰的 New Session 永远不会堆积成行。浏览器端保留该比特位的自有镜像，并且只由客户端能自行观察到的两个信号将其降下：本端首个被接受的 prompt，以及首个 `running` 帧。

扮演一张角色卡这两个信号都不产生。角色卡选择会把角色的开场白作为一个完整的 turn 播下——从 `turn/start` 到 `turn/end`——由 Host 在选择调用内部追加，其背后既没有本端发出的 prompt，也没有正在运行的 turn。Host 端的比特位落下而浏览器端仍然抬起，于是被扮演的会话仅在它是当前选中项时可见，一旦有人打开另一个会话就从侧边栏消失，并在下一次刷新重新读取列表基线时重新出现。

## Decision

当一个 `turn/start` 抵达 `Session` 的窗口时，`Session` 降下自己的 blank 镜像；两条摄入路径均如此：安装的历史页与实时追加。这采用的是 Host 自己的判据而非另立一套，因此在任何开启 turn 的路径上双方都保持一致，包括根本不经过本端输入框的路径。

该翻转经由 `observeTurnStart` 执行，它同时清除两条路径原本就会清除的待定 turn 标记，并至多触发一次 `onEngaged`。manager 把该回调镜像进它的列表行，因此被扮演的会话在开场白落地时就浮现在侧边栏，而不是等到下一次刷新。因此 `onEngaged` 命名的是 blank 会话上的首个 turn，而不仅仅是首个被接受的 prompt。

一旦观察到 turn，`handleBlank` 就拒绝一个过期的 `blank: true`，与它原有的发送守卫和 running 守卫并列。否则，一份在 Host 折叠该播下的 turn 之前读到的摘要，会重新隐藏一个其自身窗口已证明运行过的会话。

## Alternatives considered

**不再把播下的开场白算作 engagement。**这是相反方向的修复：让会话保持 blank、隐藏且可复用，直到有人发出第一条消息，与今天一次被放弃的扮演的表现一致。被否决，因为开场白是真实入库的内容，模型会把它当作自己先前的话来读；而且 blank 会话复用随后会把一个已经装着另一张卡开场白的会话交给下一次扮演——`greetingTurn` 拒绝再说第二句，那张卡便会在沉默中开场。要让这个幽灵会话名副其实，需要在复用时重播开场白，其改动大于与 Host 达成一致。

**在 sessions face 上给扮演库一个 `markEngaged` 动词。**被否决，因为这会把单个调用方的知识塞进一份跨包契约，而且只修好某人记得去调用它的那条路径。窗口本身已经携带这个事实。

**从扮演选择的响应而非日志降下该比特位。**因同样的理由被否决：响应只证明一次选择被记录，而 `turn/start` 证明存在一个 turn，只有后者才是 blank 的含义。

## Consequences

- 一次扮演会立即让其会话浮现在侧边栏并保持在那里；一次被放弃的扮演会留下一个已入列的会话，其中装着它说过的开场白。
- blank 在两端现在只有一个定义，因此未来任何由 Host 开启的 turn 无需额外的客户端工作即可可见。
- 面对过期摘要，客户端镜像又多了一种单调情形；它仍然从不自行抬起该比特位。

## Testing

`packages/client/runtime/tests/session.client.spec.ts` 覆盖三条改动路径：随历史页安装的 turn 降下该比特位并触发 `onEngaged`；流入一个已打开的 blank 会话的 turn 同样如此；以及随后到达的 `blank: true` 摘要不会重新隐藏一个窗口中已有 turn 的会话。
