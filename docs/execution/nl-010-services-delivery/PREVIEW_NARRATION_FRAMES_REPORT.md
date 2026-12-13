# PREVIEW_NARRATION_FRAMES_REPORT

NL-010 · 已登记旁白的预览帧数（task_ed941d656cd6 / dispatch ctx_42162f0e209d）

范围：只改预览探测的帧数取整、新增一个小的纯计算模块、加一个聚焦测试。
**未动**任何在途旁白恢复 / 素材 / 工作台源；未改 `local-media-probe.ts`（登记合同）、
`native-draft-plan.ts`、`openfilm-render-worker.mjs`；未执行任何 git 写入。

---

## 1. 问题

`src/host/render/preview-prepared-source.ts` 的 `probeAudio` 用

```ts
const frames=Math.round(sampleCount*fps.num/(sampleRate*fps.den));
if(frames!==expectedFrames)throw changed('The narration does not cover the planned draft');
```

把真实解码出的 PCM 采样数换算成帧并与计划帧数比较。登记与草稿规划用的是**精确向上取整**
（最后不足一帧的部分保留、不裁短 WAV、不补静音），所以一条已登记的旁白会被预览提前拒绝：

真实联验样本 `1895520 decoded sample frames / 24000 Hz, 30 fps` = `2369.4` 帧
→ 登记/计划 = `2370`，预览 `Math.round` = `2369` ≠ 2370 ⇒ `REVISION_CONFLICT`。

## 2. 改法

### 2.1 新增纯计算 `src/host/media/audio-frame-rounding.ts`

```ts
export interface AudioFrameRate { readonly num: number; readonly den: number; }
export function ceilAudioFrames(sampleCount: number, sampleRate: number, fps: AudioFrameRate): number | null;
```

- `ceil(sampleCount * fps.num / (sampleRate * fps.den))`，**分子分母都是 bigint**，
  与登记合同 `local-media-probe.ts:180-188` 的
  `ceil(numerator * BigInt(fps.num), denominator * BigInt(fps.den))` 是同一条算术
  （登记侧 `numerator = duration_ts * tb_num`、`denominator = tb_den`；WAV 下
  `duration_ts = 采样数`、`time_base = 1/sample_rate`，两者等价）。
- 浮点除法不再参与：2369.4 不会被浮点挪动后再取整。
- 输入不是正的安全整数（采样数 / 采样率 / fps.num / fps.den，含 0、负数、NaN、非整数、
  超出安全整数）或结果 < 1 帧 / > `Number.MAX_SAFE_INTEGER` 时返回 `null`，
  **不抛错、不选择错误类型**；拒绝语义留给调用方（登记侧同样对越界拒绝）。

### 2.2 `probeAudio` 只换那一行

```ts
const frames=ceilAudioFrames(sampleCount,sampleRate,fps);
if(frames===null||frames!==expectedFrames)throw changed('The narration does not cover the planned draft');
```

保留不变（逐字未改）：

- 严格解码：`-xerror -err_detect explode`，`stderr` 非空即 `The narration did not decode cleanly`；
- **预览自身解码后真实 PCM 计数**：`lstat(decodedPath,{bigint:true})` 的字节数 ÷ `2*channels`
  仍是要取整的 `sampleCount`（没有改用 `duration_ts`/`time_base`）；
- 整样本检查、`sampleCount` 安全整数检查、错时长拒绝的**错误码与措辞**
  （`ProductError('REVISION_CONFLICT','The narration does not cover the planned draft')`）；
- 返回的 `sample_rate / sample_count / channels / raw` 事实形状；
- **不裁短 WAV、不在数据端补静音**：探测只把解码结果写到工作区临时文件，源文件只读。

`frames===null`（如 metadata 里 fps.den = 0）走同一条拒绝：旧版此时算出的
`NaN/Infinity/负数` 也必然 `!== expectedFrames`，语义一致，未新增任何错误类型。

### 2.3 为聚焦测试导出 `probeAudio` / `AudioFacts`

`probeAudio` 原本是模块私有；本票把它和 `AudioFacts` 一起 `export`（**唯一生产调用点仍是
服务自身**，第 522 行未变）。这是为了让非整帧 WAV 用例直接打在受测路径上，而不是
间接经过需要真实渲染的服务。若 MAIN 更希望保持私有，可改为测试专用 seam，我按裁决调整。

## 3. 相邻最终音轨验证：检查结果（只报告，未改）

| 位置 | 行为 | 结论 |
| --- | --- | --- |
| `src/host/render/openfilm-render-worker.mjs:329-332` | 最终渲染 worker 用 `seconds` 与 `(frame-1)/30 … frame/30` 的容差窗比较，注释即 “Match the existing ceil-to-source-frame model” | **无同样的提前拒绝**（接受不足一帧的尾巴），未改 |
| `src/host/render/native-draft-plan.ts:145` | `narration.duration_frames === totalFrames`，用的是登记侧已向上取整的 `duration_frames` | **无提前拒绝**，未改 |
| `src/host/agent-driven/local-media-probe.ts:180-188` | 登记侧精确 bigint 向上取整（越界 `INVALID_REQUEST`） | 本票的对照合同，未改 |
| `src/host/media/local-narration.ts:51` | `duration_frames: Math.round(duration * 30)` —— 个人/本地 SAPI 旁白的 **receipt 字段**，是测量不是拒绝；`personal-narration.ts:30` 另用 `Math.ceil` 重算规划帧数 | 同族取整但**不产生提前拒绝**；按票只标位置，未改 |
| `src/host/media/personal-narration.ts:30,48` | 浮点 `Math.ceil(duration_seconds*30)` + `1/48000` 容差的一致性检查（个人 lane） | 非本 lane、非本票范围，未改 |
| `src/host/agent-driven/created-render-settlement.ts` / `render-snapshot.ts` / `committed-render-phases.ts` | 无音轨帧数校验 | — |

## 4. 改动清单

| 文件 | 状态 | SHA256 |
| --- | --- | --- |
| `src/host/media/audio-frame-rounding.ts` | 新增 | `dfe2fa58b20fc0e1c3f8fd81941beedb5f4daa34a5fb183fe1aa4921a920e317` |
| `src/host/render/preview-prepared-source.ts` | 修改 | `98e61698daa0072faab03b7674bc3311fd55de18fda89365856ed77fe9de2fa4` |
| `tests/agent-driven/media/preview-narration-frames.test.ts` | 新增 | `5afb7a1d277f4651498f6582d8a1906f774211aca986d3d70bc1a30e877ef6f8` |

说明：`preview-prepared-source.ts` 在本票之前就带有**其它窗口的未提交改动**
（`checkpoint_root: resolve(objects,'native-checkpoints')`、shot summary 里的
`subtitle_cues`）。这些不是本票所写，本票未改也未回退它们；本票只改了上面 diff 中的
import、`AudioFacts`/`probeAudio` 的 export 与取整那一行。

## 5. 测试（全部合成 fixture：temp 目录里的静音 WAV，无真实样片、无渲染、无浏览器、无服务）

`tests/agent-driven/media/preview-narration-frames.test.ts`（8 例）

预览探测（真实 ffprobe/ffmpeg 严格解码合成 WAV）：

1. **非整帧（打红旧版）**：`1895520 samples @24000 Hz, 30 fps` 计划 `2370` → 通过，
   `sample_count=1895520 / sample_rate=24000 / channels=1`。
2. **真实不符**：同一文件计划 `2369`（旧版的四舍五入值）、`2371`、`1` → 全部
   `REVISION_CONFLICT` + 原措辞（证明没有把四舍五入值悄悄放行）。
3. **恰好整帧基准**：`96000 samples @24000 Hz` = 恰好 `120` 帧 → 通过；计划 `121` / `119` → 拒绝。
4. **整帧不足**：`1894400 samples`（恰好 2368 帧）计划 `2370` → 拒绝。
5. **不裁短 / 不补静音**：探测前后源 WAV 逐字节相同，`sample_count*2 === 文件长度-44`，
   解码产物大小恰为 `1895520*2` 字节。

纯计算：

6. 精确向上取整（2370 / 2368 / 120 / 单采样=1 帧）、超出安全整数范围 → `null`；
7. 非正 / 非整数 / NaN / Infinity / 非安全整数输入与 `den=0`、`fps=null` → 全部 `null`（不抛错）；
8. 有理帧率边界：`8008 samples @24000 Hz @30000/1001 fps` = 恰好 10 帧，多一个采样即 11 帧
   （浮点除法在边界上不可靠，这里按有理数判定）。

### 实际命令与结果

```
pnpm exec vitest run tests/agent-driven/media/preview-narration-frames.test.ts --maxWorkers=1
  → exit 0，1 file / 8 tests 全绿（1.04s）

pnpm exec tsc --noEmit -p tsconfig.json
  → exit 0，无输出（0 错误）
```

### 反例对照（证明用例能打红旧版）

把 `probeAudio` 那一行临时改回 `Math.round(...)`（脚本单次替换，随后从 `/tmp` 备份还原，
并按磁盘 SHA 复核已还原：`98e61698…` 与改动后一致）后重跑同一文件：

```
→ 3 failed | 5 passed (8)
  ✗ keeps the last partial frame of a real registered narration（2370 被判 2369 → 拒绝）
  ✗ still refuses a narration that really does not cover the planned draft（2369 被旧版放行）
  ✗ neither trims nor pads（同一拒绝）
```

即：非整帧用例确实打在受测路径上，且旧版的四舍五入值不再被当作合法计划。

## 6. 未跑 / 已知限制

- **NOT_RUN**：`tests/agent-driven/media/preview-prepared-source.test.ts`、
  `tests/agent-driven/integration/created-preview-publication.test.ts`、
  `tests/agent-driven/integration/review-media-transport.test.ts`、
  `tests/agent-driven/integration/creative-cues.test.ts` —— 它们驱动真实 pinned 渲染
  （vendor 根在其它检出），本票明令只用合成 fixture、不重渲真实样片，且重型测试需 MAIN 资源预约。
- **NOT_RUN**：全仓测试、L2/L3/R6 门、浏览器。本票仅为 L1 pure/local。
- 未跑真实联验样本（1895520 采样那条真实旁白）：只用同形状的合成 WAV 复现同一数值。
- 登记侧 `local-media-probe.ts` 仍保留它自己的内联 bigint `ceil`；本票**没有**把它改成调用
  新模块（避免动素材/登记 lane）。两处算术等价，若 MAIN 希望单一实现，可在登记侧改用
  `ceilAudioFrames`（需保留其 `INVALID_REQUEST` 越界措辞）。
- 未提交 git；无 429。
