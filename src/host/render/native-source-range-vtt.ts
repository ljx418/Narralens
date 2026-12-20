/**
 * NL-018 子包 C · 预切片旁 WebVTT 的解析、按预切片区间重映射与确定性渲染（纯函数，无 IO）。
 *
 * 原生只读“被片段引用的素材旁”的 WebVTT（a.mp4 → a.vtt），并按片段的 #t=from,to 与 at
 * 把线索换算到成片时间（上游 clipCues：film = at + (cue − from)）。预切片的镜引用的是
 * 派生件且从零取片（#t=0,derivedTo），所以派生件旁的 VTT 必须落在派生时间轴上：源时间
 * 减去预切片入点。直接把源转写放到派生件旁会让线索整体偏移，并且会被原生的
 * transcriptOutlasts 判成“别的版本的转写”。
 *
 * 硬约束：
 * 1. 只接受单行线索的合法 WebVTT；任何解析失败都返回失败，由调用方转成可恢复拒绝。
 * 2. 重映射只做区间裁剪与平移（派生时间 = 源时间 − 预切片入点），不改文本。
 * 3. 输出是确定性的：同一输入得到逐字节相同的文本。
 */

export interface SourceRangeVttCue {
  readonly start_ms: number;
  readonly end_ms: number;
  readonly text: string;
}

export type SourceRangeVttParse =
  | { readonly ok: true; readonly cues: readonly SourceRangeVttCue[] }
  | { readonly ok: false; readonly detail: string };

const STAMP = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})\.(\d{3})$/u;
const TIMING = /^(\S+)\s*-->\s*(\S+)(?:\s.*)?$/u;
const SKIPPED_BLOCK = /^(?:NOTE|STYLE|REGION)\b/u;

function stampToMilliseconds(stamp: string): number | null {
  const match = STAMP.exec(stamp);
  if (match === null) return null;
  const hours = match[1] === undefined ? 0 : Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number(match[4]);
  if (minutes > 59 || seconds > 59) return null;
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + millis;
}

/** 毫秒 → `00:00:01.250`。 */
export function webVttStamp(milliseconds: number): string {
  if (!Number.isSafeInteger(milliseconds) || milliseconds < 0) throw new Error("INVALID_VTT_STAMP_MS");
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor(milliseconds / 60_000) % 60;
  const seconds = Math.floor(milliseconds / 1000) % 60;
  const millis = milliseconds % 1000;
  return String(hours).padStart(2, "0") + ":" + String(minutes).padStart(2, "0") + ":"
    + String(seconds).padStart(2, "0") + "." + String(millis).padStart(3, "0");
}

/**
 * 解析源转写。只接受首行为 WEBVTT、每条线索单行、时间行合法的文本；
 * 时间行之后多行、含 --> 的文本、空文本与出点不大于入点的线索都算失败。
 */
export function parseSourceRangeWebVtt(text: string): SourceRangeVttParse {
  const body = text.replace(/^\uFEFF/u, "").replace(/\r/gu, "");
  const blocks = body.split(/\n{2,}/u);
  const head = (blocks[0] ?? "").split("\n")[0] ?? "";
  if (!/^WEBVTT/u.test(head)) return { ok: false, detail: "转写不是 WebVTT（首行必须是 WEBVTT）" };

  const cues: SourceRangeVttCue[] = [];
  for (const block of blocks) {
    const rows = block.split("\n");
    if (SKIPPED_BLOCK.test(rows[0] ?? "")) continue;
    const timing = rows.findIndex((row) => row.includes("-->"));
    if (timing < 0) continue;
    if (timing > 1) return { ok: false, detail: "线索在时间行之前有多余的行" };
    const row = (rows[timing] ?? "").trim();
    const match = TIMING.exec(row);
    if (match === null) return { ok: false, detail: "时间行不合法：" + row };
    const start = stampToMilliseconds(match[1]!);
    const end = stampToMilliseconds(match[2]!);
    if (start === null || end === null) return { ok: false, detail: "时间戳不合法：" + row };
    if (end <= start) return { ok: false, detail: "线索出点不大于入点：" + row };
    const payload = rows.slice(timing + 1).join("\n").trim();
    if (payload.length === 0) return { ok: false, detail: "线索没有文本：" + row };
    if (payload.includes("\n")) return { ok: false, detail: "线索不是单行文本：" + row };
    if (payload.includes("-->")) return { ok: false, detail: "线索文本含 -->：" + row };
    cues.push({ start_ms: start, end_ms: end, text: payload });
  }
  if (cues.length === 0) return { ok: false, detail: "转写里没有线索" };
  return { ok: true, cues };
}

/**
 * 按预切片的源区间 [start_us, end_us) 裁剪并平移到派生时间轴（派生件自身从零取片）。
 * 完全落在区间外的线索被丢弃；跨越边界的线索被裁剪。时间按毫秒取整，与原生解析一致。
 */
export function remapWebVttCuesForPreslice(
  cues: readonly SourceRangeVttCue[],
  start_us: number,
  end_us: number,
): readonly SourceRangeVttCue[] {
  const remapped: SourceRangeVttCue[] = [];
  for (const cue of cues) {
    const from = Math.max(cue.start_ms * 1000, start_us);
    const to = Math.min(cue.end_ms * 1000, end_us);
    if (to <= from) continue;
    remapped.push({
      start_ms: Math.round((from - start_us) / 1000),
      end_ms: Math.round((to - start_us) / 1000),
      text: cue.text,
    });
  }
  return remapped.sort((left, right) => left.start_ms - right.start_ms || left.end_ms - right.end_ms);
}

/**
 * 上游 SPEC 的“每条线索就是一条字幕”声明（transcripts.mjs 的 CUT_NOTE）。它是一条 WebVTT 注释，
 * 其他读者照旧读文件；带上它，上游就不再把线索重新切成字幕，也不会把短线索当成逐词时间轴。
 * 派生转写由计划锚点生成，本来就是一条锚点一条字幕，所以必须带上它才能逐条对齐。
 */
export const NATIVE_ONE_CUE_PER_SUBTITLE_NOTE = "NOTE Each cue is one subtitle, as cut by hand in OpenFilm Studio.";

/** 确定性的 WebVTT 文本：与原生读取的形状一致（WEBVTT、空行、时间行、单行文本）。 */
export function renderSourceRangeWebVtt(
  cues: readonly SourceRangeVttCue[],
  options: { readonly one_cue_per_subtitle?: boolean } = {},
): string {
  if (cues.length === 0) return "WEBVTT\n";
  const blocks = cues.map((cue) => webVttStamp(cue.start_ms) + " --> " + webVttStamp(cue.end_ms) + "\n" + cue.text);
  const note = options.one_cue_per_subtitle === true ? NATIVE_ONE_CUE_PER_SUBTITLE_NOTE + "\n\n" : "";
  return "WEBVTT\n\n" + note + blocks.join("\n\n") + "\n";
}
