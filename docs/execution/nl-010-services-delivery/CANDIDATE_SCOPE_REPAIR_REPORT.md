# CANDIDATE_SCOPE_REPAIR_REPORT

NL-010 复审修复 · 生成旁白的素材归属（独审 MAJOR 4）

范围：只改本窗口独占的 `LocalAssetRegistry`、`AssetInventory`、它们的测试，并新增
`src/host/media/narration-candidate-path.ts`。**未改** `src/host/media/narration-candidate.ts`
（另一窗口在修同键路径），发布侧接入由 MAIN 按下面给出的 helper 签名完成。

---

## 1. 问题与决定

旁白候选此前发布到 `narralens-narration-candidates/narration-<sha256>.wav`（父目录内无项目分区），
而该目录位于共享的 local-asset source root 内。既有普通素材枚举 / 导入 / 散列入口按「共享」语义
处理整个 root，于是任何工程都能枚举并登记别的工程生成的候选：同一主体跨工程、以及不同主体之间
都能把别人生成的旁白登记进自己的工程；大量外国分区文件还会挤占枚举配额。

决定（按任务单）：

- 保存路径：`narralens-narration-candidates/<project_id>/narration-<sha256>.wav`，
  `project_id` 用现有固定受控格式 `/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/`（与 registry 的 `ID`、
  HTTP 路由的 `PROJECT` 完全一致，未放宽）。
- 普通素材保留现有共享语义：只要路径不在保留目录内，行为逐字节不变。
- 父目录内无项目分区的实验旧 WAV **保留在盘上**（不迁移、不改名、不删除），
  但从枚举、导入、散列入口全部排除。
- 没有第二个登记系统：候选仍走同一个 `LocalAssetRegistry.import`；
  没有新增任何「客户端声明路径」的字段，登记请求仍只有 `candidate_id`。

## 2. 唯一 scope 判据

`src/host/media/narration-candidate-path.ts`（纯函数，不读盘、不解析符号链接、不证明字节）：

```ts
export const NARRATION_CANDIDATE_DIRECTORY = 'narralens-narration-candidates';
export const NARRATION_CANDIDATE_PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

export type NarrationCandidateScope =
  | { kind: 'outside' }                    // 不在保留目录内 → 普通共享素材
  | { kind: 'legacy_unpartitioned' }       // 保留目录的直接子项 → 旧实验布局，任何工程都不可用
  | { kind: 'owned'; project_id: string; sha256: string }   // 恰好属于一个工程的合法候选
  | { kind: 'malformed' };                 // 保留目录内但不属于任何工程

export class NarrationCandidatePathError extends Error { readonly code = 'NARRATION_CANDIDATE_PATH_INVALID'; }

export function narrationCandidateScope(relativePath: string): NarrationCandidateScope;
export function isSourcePathInProjectScope(relativePath: string, projectId: string): boolean;
export function narrationCandidateDirectory(projectId: string): string;                 // 相对 source root
export function narrationCandidateRelativePath(projectId: string, sha256: string): string; // 相对 source root
```

规则：

- `outside` → `true`（共享语义原样保留，包括奇怪文件名，不再追加任何新限制）。
- `owned` → 仅当 `scope.project_id === projectId`（整串严格相等；大小写、前后缀、装饰都不算）。
- `legacy_unpartitioned` / `malformed` → 任何工程都 `false`。
- 保留目录内必须是恰好三层：`<dir>/<受控 project_id>/narration-<64位小写hex>.wav`。
  层级不对、`..`、`.`、隐藏目录、名字不匹配、工程 id 不受控，一律 `malformed`（失败关闭）。
- 判据只按路径决定，不替代既有身份：所有权、主体、source-root generation、字节摘要
  仍由既有 registry / 凭据层证明。

## 3. 三处检查（同一判据）

| 位置 | 文件 | 行为 |
| --- | --- | --- |
| 枚举 | `local-asset-registry.ts` `listSourceFiles(projectId, limit)` → `#walkSource` | 在 `found.push` **之前**过滤，因此外国分区的文件不消耗 256 的列举配额，也就不消耗上层分页额度 |
| 可信候选凭据签发 | `asset-inventory.ts` `listSourceFiles` | registry 列举结果再过一次同一判据，只为 in-scope 的文件签发 `candidate_id` |
| 可信候选凭据消费 | `asset-inventory.ts` `importAsset` | 取到凭据后、散列之前再判一次；不通过即 `NOT_FOUND` |
| registry 最终落地前 | `local-asset-registry.ts` `#import` | 读字节之前判一次；`revisions.atomic(...)` 内、写行之前再判一次 |

`hashSourceFile(projectId, relativePath, expectedIdentity)` 同样先判 scope（不 in-scope 的路径不可散列）。

签名变更（仅一个调用点，均在本窗口内）：

- `LocalAssetRegistry.listSourceFiles(limit)` → `listSourceFiles(projectId, limit)`
- `LocalAssetRegistry.hashSourceFile(relativePath, identity)` → `hashSourceFile(projectId, relativePath, identity)`

拒绝码统一为 `ProductError('NOT_FOUND', 'The selected source file is unavailable')`（HTTP 404），
路径不存在与属于别的工程回答相同，不确认别的工程的素材是否存在。

## 4. 共享文件对接方式（MAIN 合并时照此接入）

### 4.1 发布侧：`src/host/media/narration-candidate.ts`（本窗口未改）

`publishCandidate(bytes, sha256, sourceRoot)` 需要加 `projectId` 形参，并改用 helper：

```ts
import {
  narrationCandidateDirectory,
  narrationCandidateRelativePath,
} from './narration-candidate-path.js';

async function publishCandidate(bytes: Uint8Array, sha256: string, sourceRoot: string, projectId: string): Promise<string> {
  const directory = join(sourceRoot, narrationCandidateDirectory(projectId));   // <root>/narralens-narration-candidates/<project_id>
  // mkdir / lstat / realpath 校验保持原样，只是目录多一层（逐级创建即可）
  const relative = narrationCandidateRelativePath(projectId, sha256);          // <dir>/<project_id>/narration-<sha256>.wav
  const destination = join(directory, `narration-${sha256}.wav`);
  // 临时文件、link、EEXIST 时证明既有字节等逻辑完全不变
}
```

调用点：`prepareNarrationCandidate` 里 `publishCandidate(bytes, receipt.sha256, input.sourceRoot, input.projectId)`
（`input.projectId` 已是可信 UI delegate 的工程，不是请求字段）。

要点：

- `NARRATION_CANDIDATE_DIRECTORY` 常量在两个模块里各有一份；建议 `narration-candidate.ts`
  改为从新模块 re-export，避免两份常量漂移。**本窗口未动该文件**。
- `attemptRoot` 下 `join(attemptRoot, projectId, workUnitId)` 的私用目录与发布目录无关，不动。
- 旧文件不迁移：新发布全部落在分区路径；父目录里的旧 WAV 留在原处且不再可枚举/可导入。

### 4.2 另一窗口的 `tests/agent-driven/integration/narration-candidate-gateway.test.ts`

本窗口未改该文件。接入发布后需要由其 owner 同步两处期望：

- 第 242 行 `expect(body.candidate.relative_path).toMatch(/^narralens-narration-candidates\/narration-[a-f0-9]{64}\.wav$/)`
  → 需带工程分区（`narralens-narration-candidates/<project_id>/narration-<sha>.wav`）。
- 第 267 行 `expect(items).toHaveLength(1)`（`local-source-files.read` 列举到刚发布的候选）：
  **当前在本窗口改动后为红**，因为发布侧仍写无分区路径，该文件现在按设计被排除。
  MAIN 接入 4.1 后应自然恢复为 1。

### 4.3 `narration-candidate.ts` 的其它消费者

`src/app/observation/NarrationCandidateEntry.tsx` 只显示 `candidate.relative_path`，
不受分区层级影响；登记仍走既有 local-material 入口（只有 `candidate_id`，无路径字段）。

## 5. 改动清单

| 文件 | 状态 | SHA256 |
| --- | --- | --- |
| `src/host/media/narration-candidate-path.ts` | 新增 | `98ad6e9c3cf741d775edea450a7f972989ade10eb3ff72bdc909887333ee1879` |
| `src/host/agent-driven/local-asset-registry.ts` | 修改 | `b32de4e310161435a8b3e002990f53272c0a0e15fe56d98d36910c2bd99e2c9d` |
| `src/host/agent-driven/asset-inventory.ts` | 修改（保留文件内既有的 1 个 NUL 字节） | `081e2f6c5a0d38014e79a4252c9e32b77aaec9b950645d8a880713e45aba082a` |
| `tests/agent-driven/media/narration-candidate-path.test.ts` | 新增 | `476b0ec35145d7af8f3413bd503df827b8131920ee8e6edc7759293009c9c1c4` |
| `tests/agent-driven/integration/narration-candidate-scope.test.ts` | 新增 | `76214c674eb98114c44fddef0ffc5e0fe2bc8f7d9b667ea02e5a1d9f700cbe56` |

未触碰：`src/host/media/narration-candidate.ts`、`src/host/projects/asset-inventory-port.ts`
（该文件是 legacy/migrated/created source-fact 的 `AssetInventoryPort`，与 source-root 枚举无关；
本票的 `AssetInventory` 指 `src/host/agent-driven/asset-inventory.ts`）、合同/schema/DDL、其它 lane 文件。
未执行 git 写入（无 commit / push / reset / stash），用户 dirty 工作原样保留。

## 6. 测试

新增用例（全部 temp WAV + temp SQLite，无真实服务、无浏览器、无渲染）：

`tests/agent-driven/media/narration-candidate-path.test.ts`（纯判据，5 例）
普通素材 outside / 合法候选恰好归属一个工程 / 旧无分区布局任何工程都不可用 /
保留目录内一切畸形路径失败关闭 / 发布 helper 只接受受控工程 id 与完整摘要。

`tests/agent-driven/integration/narration-candidate-scope.test.ts`（真实 Host + temp SQLite，5 例）
夹具：`owner` 同时拥有工程 A 与 B，`other` 拥有工程 C；source root 内种入共享 `shared-a.wav`、
A/B/C 各自分区候选、父目录旧无分区 WAV、以及 C 分区内 300 个候选。

1. 枚举只给归属工程看到候选，跨工程同主体 / 不同主体都看不到，旧无分区文件任何工程都看不到。
2. 外国分区 300 个文件不消耗配额：A 的列举恰为 `{自己的候选, 共享素材}`（不滤会返回 256 个外国文件并丢掉共享素材）。
3. 来源候选 ID 直接复用：A 的 `candidate_id` 拿去登记 B（同主体）与 C（不同主体）都被拒 404，且三工程均无登记。
4. registry 层直接绕路：对外工程分区路径与旧无分区路径的 `hashSourceFile` / `import` 一律 `NOT_FOUND`，
   staging 为空，`created_local_asset` 为 0 行。
5. 正确工程确认登记：摘要等于候选 WAV 摘要、字节数/媒体/合成来源正确、同键重放得到同一 item、
   只出现在本工程清单、author source 与 snapshot 目录逐字节不变、revision 不变、
   source root 内候选与旧文件字节不变且旧文件仍在原路径（无迁移）。

### 实际命令与结果

```
pnpm exec vitest run tests/agent-driven/media/narration-candidate-path.test.ts --maxWorkers=1
  → exit 0，1 file / 5 tests 全绿

pnpm exec vitest run tests/agent-driven/integration/narration-candidate-scope.test.ts --maxWorkers=1
  → exit 0，1 file / 5 tests 全绿（fixture 建三个工程约 12s，整文件约 32s）

pnpm exec vitest run tests/agent-driven/integration/local-assets-host.test.ts \
                    tests/agent-driven/integration/local-assets-transport.test.ts \
                    tests/agent-driven/integration/narration-candidate-scope.test.ts \
                    tests/agent-driven/media/narration-candidate-path.test.ts --maxWorkers=1
  → exit 0，4 files / 38 tests 全绿（233.97s）

pnpm exec tsc --noEmit -p tsconfig.json
  → 本窗口文件 0 错误；仅 4 处既有错误，全部在
    tests/agent-driven/product/narration-candidate-entry.test.tsx（另一窗口未跟踪文件，
    `NarrationCandidateEntryProps.readStatus` 缺属性），与本次改动无关，未修。
```

### 反例对照（证明用例非空转）

临时把 `isSourcePathInProjectScope` 改成恒 `true` 后重跑两个新文件（随后立即从备份还原，
已核对磁盘上函数体已恢复、无 `TEMPORARY` 残留）：

```
→ 6 failed | 4 passed (10)
  ✗ 枚举只给归属工程（forA 变成 256 项且丢共享素材）
  ✗ 外国分区不消耗配额（256 vs 期望 2）
  ✗ registry 层拒绝（变成 REVISION_CONFLICT 而非 NOT_FOUND）
  ✗ 判据单测 3 例
```

即：枚举、配额、registry 落地三处门都由新判据实际生效。

## 7. 已知限制 / OPEN

- **凭据消费处的 scope 复查在本轮没有可达的失败输入**：`AssetInventory.#candidate` 早已按
  principal + project + generation 绑定凭据，跨工程复用因此先被既有绑定拒绝（第 3 项用例证明端到端 404，
  但起作用的是既有绑定，不是新增那一行）。该行是纵深防御，只由判据单测静态覆盖。
- 另一窗口的 `narration-candidate-gateway.test.ts` 当前 **1 处红**（见 4.2），属预期的中间态，
  需 MAIN 接入发布后由其 owner 同步期望；本窗口未改该文件。
- 列举预算是既有的 256 条：工程自己的候选超过 256 时会挤掉后面的共享素材（未改变既有行为，
  第 1 项用例中工程 C 因自持 301 个候选而需要 4096 的上限才能看到共享文件，已如实断言）。
- 未跑：全仓测试、真实旁白 provider、浏览器、渲染、L2/L3 门。本票仅为 L1 pure/local。
- 未提交 git；无 429。
