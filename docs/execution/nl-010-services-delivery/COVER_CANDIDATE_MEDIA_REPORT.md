# COVER_CANDIDATE_MEDIA_REPORT — NL-010 · 封面候选素材编译与校验

任务 `task_218a99c97fdc` / 派单 `ctx_2f9689ed1a38` / 终端 `term_1b60e69be0b594afd1abb64b6f7f9198`。
工作树：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。
本轮**未做任何 git 写入**（无 commit / push / reset / stash），用户 dirty 工作原样保留；
新增文件只有本报告列出的两个未跟踪文件。

**本报告不自签独立外审，也不声明任何阶段 PASS。**

---

## 1. 做了什么

新增**一个**私有模块 `src/host/media/cover-candidate-media.ts`（本票独占）与它的聚焦测试
`tests/agent-driven/media/cover-candidate-media.test.ts`。**没有改动任何既有文件**，
因此没有回归面；合同、schema、注册表、Coordinator、交付与队列文件一个字节都没动。

### 1.1 这一步是什么

从**已经授权、已经登记在项目里的那一个视频**，在两个确定的帧位置上抽出两张真实 PNG，
成为同一个工程可以选择的两个封面候选。

- 素材权利链**复用**：封面继承该素材自己的 `source` / `license` / `rights_ref` 事实，
  本模块既不发明许可，也不授予许可。
- 不是第二个视频渲染器：只向**现有受限 FFmpeg 媒体工具**逐帧要一张图，然后证明拿到的东西；
  不编码视频、不缩放、不合成。

### 1.2 保证与其落点（行号取自磁盘当前字节）

| 保证 | 落点 |
| --- | --- |
| 输入形状逐项核对（project/asset/摘要/字节数/时长帧数/宽高/帧率/权利事实） | `assertSourceFacts` L159；`assertAssetSource` L201；`assertAssetLicense` L216 |
| 帧位置是有界整数、落在源内 | L469-476（对照已核验 `duration_frames`）＋ L523-528（对照容器 `nb_frames`） |
| 两个位置必须是两个不同帧 | L477-479（同位置）＋ L562-564（抽出来是同一张图） |
| 源必须是登记的那份文件、且字节未变 | L486-489（regular file、非符号链接、size 一致）＋ L490-493（抽取前摘要）＋ L566-570（抽取后再摘要一次，L567/L569） |
| 源仍是**被核验过的那份视频**（尺寸与恒定项目帧率） | `readSourceTiming` L324-351 |
| 单帧 PNG | `readPngFacts` L276-314：签名、唯一 IHDR、至少一个 IDAT、**无 `acTL`（否则是多帧动图）**、IEND 收尾、**逐块 CRC32 校验** |
| 字节上限 | L400（`MAX_COVER_BYTES` = 16 MiB）；源侧 2 GiB（L169 与 L231） |
| 尺寸 | L404-407（PNG 自身 IHDR 宽高必须等于源宽高） |
| **帧位置真的命中** | L544-560：同一帧走**两条完全不同的路**——`select=eq(n\,N)`（按序号）与 `-ss` 到该帧**呈现区间的中点**（按时间，L545）——两条路抽出的 PNG 必须**逐字节相同**（L557） |
| 受保护的 path 不当公开 ID | `cover_id` L412-415（内容寻址，不含路径）、`relative_path` 只在私有根内、`coverCandidateSet` 里没有绝对路径 |
| 输出只在新的私有目录 | 私有根 `private_candidate_root`；发布目录 `<root>/<project_id>/<set_id>/` |
| 失败不残留 | `finally` L634-638：staging 目录必删；`.staging` 空目录用 `rmdir` 删（删不掉就留着，不误删别人的） |
| 取消 | 入口 L441-453：**取消只在这里命名一次**；文件读、媒体工具、目录各自的取消措辞都归一到 `COVER_CANCELLED` |
| 失败不留半成品 | 发布失败时删掉本次写出的文件；只有本次新建的目录才整目录删（L580-616） |

### 1.3 为什么 PNG 的校验不走 ffprobe

受限媒体工具的 `runLocalMediaTool` 会给每次调用加
`-format_whitelist mov,wav,mp3,flac,ogg`（**输入解复用器**白名单，见
`src/host/agent-driven/local-media-probe.ts:35`）。PNG 不在其中，ffprobe 打不开它。
本票独占范围只有新模块与测试，**没有改 `local-media-probe.ts` / `media-process-policy.mjs`**，
所以 PNG 的单帧、尺寸、完整性由**模块自己读 PNG 结构**证明（CRC32 逐块校验）。
测试里另外用**普通 ffprobe**（不经受限工具）独立复核「PNG 能读、单帧」。

### 1.4 帧位置为什么可以这样证明

恒定帧率下，第 N 帧的呈现时间落在 `((N-1)/fps, N/fps]`。所以 `-ss (N-0.5)/fps`
必然选中第 N 帧，而 `select=eq(n\,N)` 按**解码序号**选同一帧。两条路互相独立，
字节相同 ⇒ 取到的就是第 N 帧，不是邻居。（N=0 时 `-ss` 用 `start_time`。）
实测见 §3 的「命中指定位置」用例：模块产物与**模块外**独立抽取的同一帧 sha256 相同。

---

## 2. 现有接线：owner-scoped 已登记输入怎么拿（本票未改 Registry / Coordinator）

`LocalAssetRegistry.resolve(project, assetId, caller)`（`src/host/agent-driven/local-asset-registry.ts:734`）
→ `#resolve`（L739-752），**精确顺序**：

1. `this.#access(project, caller)`（L743）——`#access`（L267-276）依次：
   已关闭 ⇒ `CAPABILITY_UNAVAILABLE`；`!isTrustedCallerContext(caller)` 或
   `caller.channel === 'native_bridge'` ⇒ `UNAUTHORIZED`；
   `this.#owner.assertOwner(project, caller.principal_id)`（**owner 校验**）；`this.#schema()`。
2. `const row = this.#row(project, assetId)`；没有 ⇒ `NOT_FOUND`（L745-746）。
3. `this.#assertStorage()`（L747）。
4. `const path = join(this.#objects, row.token)`（L748）——**blob 的绝对路径**。
5. `await this.#hashFile(this.#at(this.#objectsFd, row.token), row.asset.sha256, false, path, true)`（L749）
   ——**用 fd 重新对一遍已登记的摘要**（与本模块做的事同源）。
6. `this.#access(project, caller)` **再来一次**（L750）——读前读后各判一次 owner。
7. 返回 `{ asset: row.asset, absolute_path: path }`（L751）——`absolute_path` 是 Host-only 的。

另有 `blobPathForFact(asset)`（L727-732）：给校验器用的 Host-only 路径解析，
要求 `canonicalDigest(row.asset) === canonicalDigest(asset)`，否则 `REVISION_CONFLICT`。

**下一步接线的类型映射**（Registry 的 `LocalAsset` → 本模块的 `CoverSourceFacts`）：

| `CoverSourceFacts` | 来自 | 备注 |
| --- | --- | --- |
| `project_id` | `asset.project_id` | |
| `asset_id` | `asset.asset_id` | |
| `sha256` | `asset.sha256` | `resolve` 已按它复核过一遍 |
| `bytes` | `asset.bytes` | |
| `duration_frames` | `asset.media.duration_frames` | |
| `width` / `height` | `asset.media.width` / `.height` | **是 `number \| null`**：音频资产为 null ⇒ 本模块以 `COVER_SOURCE_INVALID` 拒 |
| `fps` | **Registry 不携带** | 见 §6 OPEN-1：由项目档（profile）提供项目帧率，调用方必须补齐 |
| `source` / `license` / `rights_ref` | `asset.source` / `.license` / `.rights_ref` | 原样携带，本模块不改写 |

调用形状（下一步由 MAIN 接，本票不接）：

```ts
const { asset, absolute_path } = await registry.resolve(project, assetId, caller);
const set = await compileCoverCandidates({
  source: {
    absolute_path,                                  // Host-only，绝不进 DTO
    facts: {
      project_id: asset.project_id,
      asset_id: asset.asset_id,
      sha256: asset.sha256,
      bytes: asset.bytes,
      duration_frames: asset.media.duration_frames,
      width: asset.media.width,                     // null ⇒ 拒
      height: asset.media.height,
      fps: { num: profile.fps_num, den: profile.fps_den },   // ← Registry 没有，见 OPEN-1
      source: asset.source,
      license: asset.license,
      rights_ref: asset.rights_ref,
    },
  },
  frame_indices: [firstFrame, secondFrame],
  private_candidate_root: privateRoot,
});
```

---

## 3. 实际命令与结果

| 命令 | exit | 结果 |
| --- | --- | --- |
| `./node_modules/.bin/tsc --noEmit` | 0 | 17:05 与 17:10 两次全仓库无诊断（含本票两个文件）；**17:13 交还前**：全仓库出现 1 条诊断，来自并发会话正在写的 `tests/app/m5-job-cancel.test.tsx:191`（未跟踪、17:12:55 写入），**不是本票文件、本票未触碰**；本票两个文件的诊断数为 **0** |
| `vitest run --maxWorkers=1 --no-file-parallelism tests/agent-driven/media/cover-candidate-media.test.ts` | 0 | 1 file / **14 tests 全绿**（2.1 s） |

只跑轻量单 worker；**未**起浏览器、**未**跑 GPU/渲染、**未**跑长片、**未**跑全库。

### 3.1 14 个用例

1. **两个不同的封面从同一个登记视频编译出来**：格式/项目/资产/源摘要、两张 PNG、
   帧序号 3 与 11、尺寸 160×90、字节 >0 且 ≤16 MiB、两张 sha256 **不同**、
   `cover_id` 形如 `cover-<32hex>` 且不含 `/`、许可与来源事实**原样**、源字节**未变**。
2. **只写进私有候选目录**：每张 PNG 存在于 `<root>/<relative_path>` 且内容摘要相符；
   `JSON.stringify(set)` 里**没有**源路径、没有私有根、没有临时目录。
3. **命中指定位置**：模块产物与**模块外**独立抽取的同一帧 sha256 **逐字节相同**（帧 7、29）。
4. **PNG 能读、单帧**：PNG magic 正确；普通 ffprobe 读出 `codec_name=png`、宽高相符、
   `nb_read_frames=1`。
5. **越界位置** ⇒ `COVER_FRAME_OUT_OF_RANGE`；**私有根里什么都不剩**。
6. **同一位置给两次** ⇒ `COVER_FRAME_NOT_DISTINCT`；什么都不剩。
7. **一帧冒充两个位置**（造一段每帧都一样的视频，位置 3 与 17）⇒ `COVER_FRAME_NOT_DISTINCT`；什么都不剩。
8. **源字节漂移**（同长度、内容改一个字节）⇒ `COVER_SOURCE_CHANGED`；什么都不剩。
9. **源长度变了** ⇒ `COVER_SOURCE_CHANGED`；什么都不剩。
10. **源不是媒体** ⇒ `COVER_EXTRACTION_FAILED`；什么都不剩。
11. **开始前就取消** ⇒ `COVER_CANCELLED`；什么都不剩。
12. **运行中取消** ⇒ `COVER_CANCELLED`；什么都不剩。
13. **同一请求编译两次 ⇒ 同一个 set，且不重写**：set_id 相同、`compiled_at` 仍是第一次的、
    `covers.json` 字节不变、私有根里只有 `proj-cover`。
14. **拒绝码只用合同已有的词表**：`INVALID_REQUEST` / `CAPABILITY_UNAVAILABLE` /
    `HOST_RESOURCE_EXHAUSTED`，并给非本模块错误一个兜底。

---

## 4. 反例对照（证明新用例非空转）

每组对照后都把生产文件从 `/tmp/cov_backup/` 还原，`sha256sum` 确认**逐字节相同**
（`4e2812b4288ee35b5473fa40677b68adc65b8235e834643b5ebd36fae35cc353`），再在还原字节上重跑 14 tests 全绿。

| # | 对照改动 | 实测 |
| --- | --- | --- |
| NC-A | 去掉「两张必须是两个不同帧」判定（L562-564） | **1 failed**：一帧冒充两个位置的用例变绿失败 |
| NC-B | 让第二条取帧路（按时间）永远落在第 0 帧 | **5 failed**：所有成功编译的用例都红（证明「两条路必须一致」是承重的） |
| NC-C | 去掉源摘要比对（抽取前 + 抽取后） | **1 failed**：字节漂移用例红 |
| NC-D | 不清理 staging 目录 | **2 failed**：两个「什么都不剩」用例红 |
| NC-E | 去掉入口处**唯一**命名取消的那一处 | **1 failed**：运行中取消用例红 |
| NC-F | 只去掉「对照已核验时长」的越界判定 | **0 failed**：另一处越界判定（容器帧数）仍然兜住 ⇒ 该规则**双重强制** |
| NC-F2 | 两处越界判定一起去掉 | **1 failed**：越界用例红（变成 `COVER_EXTRACTION_FAILED`） |

NC-B 即票面要求的「证明命中指定位置这件事是真的」：把第二条路弄错，全部成功路径立刻打红。

---

## 5. 改动清单（磁盘 SHA256）

| 文件 | 状态 | SHA256 |
| --- | --- | --- |
| `src/host/media/cover-candidate-media.ts` | 新增 | `4e2812b4288ee35b5473fa40677b68adc65b8235e834643b5ebd36fae35cc353` |
| `tests/agent-driven/media/cover-candidate-media.test.ts` | 新增 | `467681fe4508177f1c66fb7b5aa5ad45cbb966597032840e9b496cd486d1b432` |
| `docs/execution/nl-010-services-delivery/COVER_CANDIDATE_MEDIA_REPORT.md` | 新增（本报告） | 见交付时另记 |

未触碰：`local-asset-registry.ts`、`local-media-probe.ts`、`media-process-policy.mjs`、
`local-asset-input` 枚举、任何合同/schema、Coordinator、`src/host/delivery/**`、
渲染与队列相关文件、其它 lane 的任何文件。

---

## 6. 精确未覆盖项 / OPEN

1. **OPEN-1（接线缺口，需 MAIN 定）**：`LocalAsset` **不携带项目帧率**。本模块要求
   `fps: {num, den}`（必须是恒定项目帧率，否则帧位置证明不成立）。下一步接线时，
   帧率只能从项目档 / 工程设置取，并把「资产 media 事实」与「项目帧率」合成一份
   `CoverSourceFacts`。本模块**不猜**这个数。
2. **OPEN-2**：`asset.media.width/height` 是 `number | null`。本模块对 null 直接拒
   （`COVER_SOURCE_INVALID`）；「这是音频还是视频」的判定留给调用方。
3. **OPEN-3**：本模块只做**媒体**部分。`intake selection`（哪个封面被选中）与
   「正式交付 supplement」按票面留给下一轮 MAIN；候选**没有**写进任何已提交工程，
   也**没有**注册成 `LocalAsset`。
4. **OPEN-4**：候选目录里的 `covers.json`（0600）是本模块自己的私有描述文件，
   **不是**合同 DTO，也没有 schema。下一步若要上 wire，需要 MAIN 定字段与版本号。
5. **OPEN-5**：本模块假定**同一项目单写者**。并发两次同请求编译：第二次会命中已发布目录
   走「读回并复核」的路；只有「两次都在发布前落地」这一极窄窗口才可能互相覆盖文件
   （覆盖时按内容摘要判定，不同就拒），此窗口**无专门 fixture**。
6. **OPEN-6**：未跑整片/长视频（帧位置证明对长片同样成立，但没有长片实测）、
   未跑真实 Gateway、未跑 L2/FS/L3 任何层面验证；`vitest` 只跑了本报告列出的一条命令。
6b. **OPEN-6b**：本工作树里**有并发会话在同时写文件**（17:12 前后新增了
   `src/host/proposal-comparison-receipt.ts`、`tests/app/m5-job-cancel.test.tsx` 等未跟踪文件）。
   因此交还时的全仓库 `tsc --noEmit` 有 1 条与本票无关的诊断。本票**没有**触碰这些文件，
   也没有替别人修。本票两个文件的诊断数为 0。
7. **OPEN-7**：未验证「源文件在抽取过程中被替换」的极端情形——摘要前后各比一次，
   但**替换后摘要恰好相同**是不可能的（摘要相同即字节相同），所以这一条实际已被覆盖；
   真正没覆盖的是「抽取完成后源被替换」——此时候选已经是本次请求的正确字节，
   下次请求会自己再拒。
8. 期间未收到 429。
