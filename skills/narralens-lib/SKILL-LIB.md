# Narralens skill library

Reusable fragments for skills that talk to the Narralens Host. The entry skill
(`skills/narralens/SKILL.md`) is the one an agent loads; the fragments here are the
parts that more than one skill needs, kept apart so they can be corrected once.

| fragment | what it is |
|---|---|
| `lib/agent-registry.ts` | The typed view of the frozen registry: tool names, resource URIs, route metadata and the error table, read from the same modules the façade uses. |
| `lib/personal-v1.md` | 个人V1固定素材准备、测时旁白、正常工作台决定与重导出流程。 |
| `lib/errors.md` | The contract's error codes, what each one means and what to do about it. |
| `lib/reconnect.md` | What to do when the Host is unreachable, a cursor expires or a call is interrupted. |

## Using the registry view

```ts
import { exposedToolNames, AGENT_RESOURCES, errorCodeForStatus } from "./lib/agent-registry.js";

exposedToolNames();       // the exact tool allowlist, in registry order
AGENT_RESOURCES;          // the resource URIs and the route each projects from
errorCodeForStatus(410);  // "CURSOR_EXPIRED"
```

The view is built from `contracts/agent-driven-a.registry.json` and the production
validator, so it cannot drift from what the façade actually exposes. If the contract
changes, the view throws at load time instead of describing the old surface.

## What this library does not do

It does not talk to the Host, does not start processes and does not hold credentials.
It is a description of the contract surface plus the runbooks for handling its
failures. Starting the server is `skills/narralens/bin/narralens-mcp.mjs`.

## 创作研究与内容准备（按需读取）

- `lib/creator-reference.md`：参考样本与有证据的方法卡；不是已训练风格模型。
- `lib/personal-outline.md`：个人观点、大纲、短句旁白；不虚构个人经历。
- `lib/visual-and-voice-intent.md`：逐句画面用途及待声音服务的文本意图。

这些内容模块不启动Host/音频服务、不改变MCP权限，也不签署人工决定。

- `lib/narrative-method-cards.md`：六类有时间码依据的初步叙事方法，按主题选择，不等于账号风格模型。
- `lib/outline-composer.md`：把用户观点与可选方法组织成大纲、短句旁白、镜头/声音意图；含新题自检。

- `lib/visual-storytelling.md`：对象/状态驱动的图解作者方法入口、开源复用和跨镜艺术一致性；不新增生产状态。
