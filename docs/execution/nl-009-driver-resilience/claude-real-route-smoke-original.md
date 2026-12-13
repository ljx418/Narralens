# NL-010 — 真实 ClaudeCode CLI 调用 owned-runtime MCP 的只读回执（脱敏）

- 日期：2026-12-07
- 工作树：`Narralens-agents/main-integration`，HEAD `fe665c3`
- 授权范围（MAIN/协调者）：Host 第 96 代 ready，root 为
  `/home/administrator/.local/state/narralens-v1-personal-film-001`；
  只读调用 `narralens_workflow_route_read`，一次性 `--mcp-config`，不写发布与渲染，
  不发送素材与私密凭据，沿用当前已授权供应商，不修改设置。
- 本文件不含任何凭据：未读取 `connection.json`，未记录 token、Authorization 头或私密素材。

## 1. 可复现命令（在仓库根执行）

```sh
claude -p 'Use the narralens skill. Then call exactly one MCP tool from server narralens-owned: narralens_workflow_route_read with arguments {"template_id":"route-e15f7c77-f1c1-4897-94c7-b3e38670e2a6","version":2}. Do not call any other MCP tool and do not read or write any file. After the call, output only the tool structured result as JSON.' \
  --mcp-config '{"mcpServers":{"narralens-owned":{"type":"stdio","command":"node","args":["--import","tsx/esm","tools/agent-mcp.ts","--root","/home/administrator/.local/state/narralens-v1-personal-film-001"]}}}' \
  --strict-mcp-config \
  --allowedTools "mcp__narralens-owned__narralens_workflow_route_read" \
  --output-format json
```

## 2. 实测结果

| 项 | 值 |
|---|---|
| 进程退出码 | `0` |
| `subtype` / `is_error` | `success` / `false` |
| `stop_reason` / `terminal_reason` | `end_turn` / `completed` |
| `permission_denials` | `[]` |
| `num_turns` | `3` |
| 实际调用工具名 | `mcp__narralens-owned__narralens_workflow_route_read` |
| 实际入参 | `{"template_id":"route-e15f7c77-f1c1-4897-94c7-b3e38670e2a6","version":2}` |
| 模型 | `MiniMax-M4`（沿用当前已授权供应商，未切换） |

调用真实性由本机会话记录
`~/.claude/projects/-mnt-c-workspace-videoworkline-Narralens-agents-main-integration/05821630-24d0-4f9d-9038-be37d5c91e45.jsonl`
中的 `tool_use` / `tool_result` 块佐证（非模型自述）。

## 3. MCP 工具回执原文（公开给该 Agent 的路线合同元数据）

```json
{
  "template_id": "route-e15f7c77-f1c1-4897-94c7-b3e38670e2a6",
  "version": 2,
  "parent_version": 1,
  "definition_sha256": "8e255c67331662de4c6ee958a65c739d3d5ebcf3b8373c147e6ed29f6d9a65be",
  "definition": {
    "title": "先看证据｜工业规模与生产率同框",
    "narrative": "evidence_first",
    "chart_accent": "teal",
    "nodes": [
      { "id": "definition", "after": [], "capabilities": [] },
      { "id": "sample", "after": ["definition"], "capabilities": ["clip.prepare", "snapshot.render"] },
      { "id": "delivery", "after": ["sample"], "capabilities": ["qc.inspect", "delivery.package"] }
    ]
  },
  "executor": {
    "template_id": "personal-short-film",
    "template_version": 1,
    "execution_digest": "4359ab2f62a1fec87610dc02c9b13feb8177333f7638ad3e232339e80930311f"
  },
  "published": true
}
```

回执形状与 `src/contracts/workflow-route-contract.ts` 的 `workflow.route.read` 输出合同一致
（`template_id`/`version`/`parent_version`/`definition_sha256`/`definition`/`executor`/`published`）。

## 4. 本轮同时被证实的三件事

1. **客户端工具命名**：`mcp__<server 名>__<工具名>`，即
   `mcp__narralens-owned__narralens_workflow_route_read`；`--allowedTools` 用该全名即可只放行这一条。
2. **一次性发现**：`--mcp-config` + `--strict-mcp-config` 可在不写任何持久配置的前提下接入
   owned-runtime 入口；`claude mcp` 子命令不接受 `--mcp-config`（子命令只能走
   `claude mcp add/get/list`，那会写配置）。
3. **cwd 约束**：`node --import tsx/esm` 按执行 `claude` 的目录解析，仓库根以外会
   `ERR_MODULE_NOT_FOUND: Cannot find package 'tsx'`；因此命令必须在仓库根执行，或改用绝对路径。

## 5. 未做 / 待新 Run

- 未调用任何写工具，未发布、未渲染、未改设置、未切供应商、未启动或停止 Host。
- **Skill 工具不可用**：会话中 `Skill{skill:"narralens"}` 返回
  `Unknown skill: narralens`。工作树没有 `.claude/`（故没有 `.claude/skills/`），
  仓库的 `skills/narralens/SKILL.md` 不是本会话可调用的项目 Skill。本次调用未受影响
  （模型直接按授权入参调用了 MCP 工具），但“使用现有创作 Skill”这一条在本会话中
  实际未成立；是否把该 Skill 装到 `.claude/skills/` 或插件，属 MAIN/Codex 决定，本票未改。
- 实际交接写入（save/prepare/binding 交接）等新 Run。
