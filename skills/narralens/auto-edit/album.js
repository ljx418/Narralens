"use strict";
const $ = (id) => document.getElementById(id),
  v = $("clip"),
  items = album.media,
  clock = () => performance.now() / 1000;
let pos = 0,
  last = null,
  draft = null,
  reply = null,
  continuous = false,
  elapsed = 0,
  since = 0,
  rec = null,
  streams = [],
  trace = [],
  zero = 0,
  pausedAt = null,
  delay = 0,
  kind = "",
  busy = false;
let doc = {
  format: "narralens.reaction@1",
  account: album.account,
  session: album.session,
  round: 1,
  groups: items.map((x) => x.group),
  names: {},
  notes: [],
};
let db,
  stack = [],
  future = [],
  revision = 0;
const STATE_LABELS = {
  queued: "排队中",
  working: "准备中",
  ready: "已就绪",
  short: "短预览",
  failed: "失败",
  cancelled: "已取消",
  offline: "离线",
};
let progQueue = null,
  queueShowAll = false,
  galleryCards = [],
  gallerySig = "",
  stageMediaUrl = "",
  stageMediaState = "",
  stageMediaOffset = 0,
  pendingJumpSourceAt = null,
  pendingJumpAutoPlay = false,
  pendingTargetUncovered = false,
  pendingSeek = null,
  mountSeq = 0,
  clipEndSource = null,
  boundedJump = false,
  upgradeReadyForPos = -1,
  previewRequested = new Set();

function mediaOffset(m) {
  const n = Number(m?.offset);
  return Number.isFinite(n) && n > 0 ? n : 0;
}
function shortDurationOf(m) {
  const n = Number(m?.shortDuration ?? m?.previewDuration);
  return Number.isFinite(n) && n > 0 ? n : null;
}
function isShortUncovered(m, srcSec, knownDur = null) {
  if (!m || m.photo || m.state !== "short" || !Number.isFinite(srcSec)) return false;
  const baseStart = (Number(m.first) || 0) / 30;
  const off = mediaOffset(m);
  const local = srcSec - baseStart - off;
  if (local < -0.05) return true;
  const dur = knownDur !== null && Number.isFinite(knownDur) && knownDur > 0 ? knownDur : shortDurationOf(m);
  if (dur !== null && local >= dur - 0.1) return true;
  return false;
}
function requestPreviewAt(m, srcSec) {
  if (!m || !isProgressiveMode()) return;
  const at = Number.isFinite(srcSec) ? srcSec : ((Number(m.first) || 0) / 30);
  const key = m.id + "@" + Math.round(at * 10);
  if (!previewRequested.has(key)) {
    previewRequested.add(key);
    queueAction("preview", m.id, at);
  }
}
function hasLocalSound(m) {
  return Boolean(m && (m.previewSound ?? m.sound));
}
function hasFilmSound(m) {
  return Boolean(m && m.sound);
}
function isItemPlayable(m) {
  return Boolean(m && typeof m.url === "string" && m.url.trim());
}
function isProgressiveMode() {
  return Boolean(album?.progressive || progQueue);
}
function stateLabelOf(m) {
  if (!m || !m.state) return "";
  if (m.state === "working" && m.percent !== null && m.percent !== undefined && Number.isFinite(Number(m.percent))) {
    return "准备中 · 当前文件 " + Math.round(Number(m.percent)) + "%";
  }
  return STATE_LABELS[m.state] || m.state;
}
function stateToneClass(state) {
  if (state === "working") return " is-work";
  if (state === "short" || state === "queued") return " is-short";
  if (state === "failed" || state === "cancelled" || state === "offline") return " is-err";
  return "";
}
function message(s) {
  $("status").textContent = s;
}
function save() {
  if(window.studio)return storeStudio();
  if (!db) {
    $("saved").textContent = "临时会话 · 请备份";
    return;
  }
  let n = ++revision;
  try {
    const tx = db.transaction("sessions", "readwrite");
    tx.objectStore("sessions").put(doc, album.session);
    tx.oncomplete = () => {
      if (n === revision) $("saved").textContent = "已在本机保存";
    };
    tx.onabort = () => message("保存失败，请备份并检查本机空间");
  } catch {
    $("saved").textContent = "保存失败 · 请备份";
  }
}
function change(fn, erase = false) {
  if (erase) {
    stack = [];
    future = [];
  } else {
    stack.push(structuredClone(doc));
    if (stack.length > 25) stack.shift();
    future = [];
  }
  fn();
  save();
  paint();
}
function historyMove(src, dest) {
  if (!src.length) return;
  dest.push(doc);
  doc = src.pop();
  reply = null;
  save();
  paint();
}
const current = () => items[pos];
function anchor() {
  const m = current();
  if (!m) return { media: null, from: null };
  if (m.photo) return { media: m.id, from: null };
  const baseStart = (Number(m.first) || 0) / 30;
  const baseEnd = (Number(m.last) || 0) / 30;
  if ((pendingTargetUncovered || (pendingSeek && pendingSeek.seq === mountSeq)) && pendingJumpSourceAt !== null) {
    return {
      media: m.id,
      from: Math.max(baseStart, Math.min(baseEnd, pendingJumpSourceAt)),
    };
  }
  const off = stageMediaUrl ? stageMediaOffset : mediaOffset(m);
  const playSec = stageMediaUrl && Number.isFinite(v.currentTime) ? v.currentTime : 0;
  return {
    media: m.id,
    from: Math.min(baseEnd, baseStart + off + playSec),
  };
}
function time() {
  return (pausedAt ?? clock()) - zero - delay;
}
function mark(event) {
  if (rec?.state !== "recording") return;
  trace.push({
    ...anchor(),
    event,
    wall: clock() - zero,
    at: event === "start" ? 0 : time(),
    rate: v.playbackRate,
    playing: !v.paused && !current().photo,
  });
}
function jump(a) {
  let i = items.findIndex((m) => m.id === a.media);
  if (i < 0) return;
  const m = items[i];
  const srcAt = a.from ?? m.first / 30;
  select(i, false, srcAt - m.first / 30 - mediaOffset(m), srcAt);
}
function localEndOf(m, endSrc) {
  const baseStart = (Number(m?.first) || 0) / 30;
  const off = stageMediaUrl ? stageMediaOffset : mediaOffset(m);
  return Math.max(0, endSrc - baseStart - off);
}
v.addEventListener("timeupdate", () => {
  if (clipEndSource === null || !stageMediaUrl || pendingTargetUncovered) return;
  if (pendingSeek && pendingSeek.seq === mountSeq) return;
  const m = current();
  if (!m || m.photo) return;
  const curSrc = anchor().from;
  if (curSrc !== null && curSrc >= clipEndSource - 0.03) {
    const endLocal = localEndOf(m, clipEndSource);
    clipEndSource = null;
    boundedJump = false;
    continuous = false;
    v.pause();
    if (Number.isFinite(v.duration) && Number.isFinite(endLocal) && endLocal < v.duration - 0.02) {
      try { v.currentTime = endLocal; } catch {}
    }
    tick();
  }
});
function updateStageMetaUI(m) {
  const badge = $("stageBadge"), priBtn = $("stagePriorityBtn"), upBan = $("upgradeBanner"), snd = $("stageSoundPill");
  if (snd) {
    if (!m || m.photo) {
      snd.hidden = true;
    } else if (hasFilmSound(m)) {
      snd.hidden = false;
      snd.className = "prog-pill";
      snd.textContent = "回看有声 · 可用于成片";
    } else if (hasLocalSound(m)) {
      snd.hidden = false;
      snd.className = "prog-pill";
      snd.textContent = "回看有声 · 暂不入片";
    } else {
      snd.hidden = true;
    }
  }
  if (!badge || !priBtn || !upBan) return;
  if (!isProgressiveMode() || !m || !m.state || m.state === "ready") {
    badge.hidden = true;
    priBtn.hidden = true;
  } else {
    badge.hidden = false;
    badge.className = "prog-pill" + stateToneClass(m.state);
    badge.textContent =
      m.state === "short"
        ? "短预览" + (mediaOffset(m) > 0 ? " · 偏移 +" + mediaOffset(m).toFixed(1) + "s" : "")
        : stateLabelOf(m);
    priBtn.hidden = m.state !== "short";
  }
  upBan.hidden = upgradeReadyForPos !== pos;
}
function renderStageEmpty(m) {
  const box = $("stageEmpty");
  if (!box) return;
  box.hidden = false;
  const ttl = $("stageEmptyTitle"), desc = $("stageEmptyDesc"), acts = $("stageEmptyActions");
  const lbl = stateLabelOf(m) || "准备中";
  ttl.textContent = "第 " + (pos + 1) + " 条 · " + lbl;
  const parts = [];
  if (m.state === "queued") parts.push("已加入短预览优先队列，就绪后自动播放；也可先看其他素材。");
  else if (m.state === "working") parts.push("后台正在生成预览" + (m.engine ? "（" + m.engine + "）" : "") + "，原片只读不改动。");
  else if (m.state === "failed") parts.push("此素材预处理失败，可单条重试，不影响其他素材。");
  else if (m.state === "cancelled") parts.push("此素材任务已取消，可随时重新加入队列。");
  else if (m.state === "offline") parts.push("外部源文件当前离线，请先在作品目录重连。");
  else parts.push("等待素材就绪，期间可继续写笔记或切看其他条。");
  desc.textContent = parts.join(" ");
  acts.replaceChildren();
  if (m.state === "queued" || m.state === "working") {
    el(acts, "button", "优先短预览", () => queueAction("preview", m.id, pendingJumpSourceAt ?? m.first / 30));
    el(acts, "button", "优先完整版", () => queueAction("priority", m.id));
  } else if (m.state === "failed" || m.state === "cancelled") {
    const b = el(acts, "button", "重试此条", () => queueAction("retry", m.id));
    b.className = "solid";
  }
  if (progQueue?.paused && m.state !== "offline") {
    el(acts, "button", "继续队列", () => queueAction("resume"));
  }
}
function applyPendingSeek(seq) {
  if (!pendingSeek || pendingSeek.seq !== seq || seq !== mountSeq) return;
  if (v.currentSrc && pendingSeek.url && !v.currentSrc.endsWith(pendingSeek.url)) return;
  const ps = pendingSeek;
  pendingSeek = null;
  const m = current();
  if (!m || m.photo) return;
  const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : null;
  if (m.state === "short" && ps.sourceSec !== null && isShortUncovered(m, ps.sourceSec, dur)) {
    pendingTargetUncovered = true;
    pendingJumpSourceAt = ps.sourceSec;
    pendingJumpAutoPlay = ps.playAfter;
    continuous = false;
    v.pause();
    requestPreviewAt(m, ps.sourceSec);
    message("短预览未覆盖 " + ps.sourceSec.toFixed(1) + " s，已保留源时刻并按需请求预览。");
    tick();
    return;
  }
  pendingTargetUncovered = false;
  const target = dur !== null ? Math.max(0, Math.min(ps.localSec, dur)) : Math.max(0, ps.localSec);
  try { v.currentTime = target; } catch {}
  v.playbackRate = +$("speed").value;
  if (ps.playAfter) {
    v.play().catch(() => {
      if (ps.seq !== mountSeq) return;
      continuous = false;
      message("点播放继续");
    });
  }
  tick();
}
function mountCurrentMedia(m, go, offsetSec, sourceAt = null) {
  const seq = ++mountSeq;
  const box = $("stageEmpty");
  const prevUrl = stageMediaUrl;
  const prevOffset = stageMediaOffset;
  pendingSeek = null;
  pendingJumpAutoPlay = Boolean(go);
  stageMediaUrl = m.url || "";
  stageMediaState = m.state || "ready";
  stageMediaOffset = mediaOffset(m);
  upgradeReadyForPos = -1;
  if (!isItemPlayable(m)) {
    pendingTargetUncovered = false;
    v.hidden = true;
    $("photo").hidden = true;
    v.removeAttribute("src");
    v.load();
    renderStageEmpty(m);
    updateStageMetaUI(m);
    return;
  }
  if (box) box.hidden = true;
  v.hidden = m.photo;
  $("photo").hidden = !m.photo;
  if (m.photo) {
    pendingTargetUncovered = false;
    v.removeAttribute("src");
    v.load();
    $("photo").src = m.url;
    updateStageMetaUI(m);
    return;
  }
  const sameLoadedVideo = prevUrl && prevUrl === m.url && prevOffset === stageMediaOffset && Boolean(v.getAttribute("src"));
  const knownDur = sameLoadedVideo && Number.isFinite(v.duration) && v.duration > 0 ? v.duration : null;
  if (m.state === "short" && sourceAt !== null && isShortUncovered(m, sourceAt, knownDur)) {
    pendingTargetUncovered = true;
    pendingJumpSourceAt = sourceAt;
    continuous = false;
    v.pause();
    if (!sameLoadedVideo) {
      v.src = m.url;
      v.playbackRate = +$("speed").value;
    }
    requestPreviewAt(m, sourceAt);
    message("短预览未覆盖 " + sourceAt.toFixed(1) + " s，已保留源时刻并按需请求预览。");
    updateStageMetaUI(m);
    return;
  }
  pendingTargetUncovered = false;
  const seek = Math.max(0, Number(offsetSec) || 0);
  if (sameLoadedVideo) {
    v.playbackRate = +$("speed").value;
    if (v.readyState >= 1) {
      const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : null;
      try { v.currentTime = dur !== null ? Math.min(seek, dur) : seek; } catch {}
      if (go) {
        v.play().catch(() => {
          if (seq !== mountSeq) return;
          continuous = false;
          message("点播放继续");
        });
      }
    } else {
      pendingSeek = { seq, url: m.url, localSec: seek, sourceSec: sourceAt, playAfter: Boolean(go) };
    }
    updateStageMetaUI(m);
    return;
  }
  v.removeAttribute("src");
  v.load();
  v.src = m.url;
  v.playbackRate = +$("speed").value;
  pendingSeek = { seq, url: m.url, localSec: seek, sourceSec: sourceAt, playAfter: Boolean(go) };
  if (v.readyState >= 1) {
    applyPendingSeek(seq);
  }
  updateStageMetaUI(m);
}
function select(i, go = false, offset = 0, sourceAt = null, opts = null) {
  clipEndSource = null;
  boundedJump = false;
  if (i < 0 || i >= items.length) {
    continuous = false;
    return;
  }
  if (i !== pos) last = anchor();
  v.pause();
  pos = i;
  const isBounded = Boolean(opts && opts.bounded);
  boundedJump = isBounded;
  continuous = isBounded ? false : go;
  elapsed = 0;
  since = clock();
  const m = current();
  if (isBounded && !m.photo && opts.endSource != null && Number.isFinite(Number(opts.endSource))) {
    const baseEnd = (Number(m.last) || 0) / 30;
    clipEndSource = Math.min(baseEnd, Number(opts.endSource));
  }
  pendingJumpSourceAt = sourceAt !== null ? sourceAt : (m.first / 30 + Math.max(0, Number(offset) || 0));
  mountCurrentMedia(m, go, offset, pendingJumpSourceAt);
  if (!isItemPlayable(m) && isProgressiveMode() && (m.state === "queued" || m.state === "working")) {
    requestPreviewAt(m, pendingJumpSourceAt);
  }
  mark("switch");
  updateGalleryActive();
  tick();
}
function tick() {
  let m = current();
  if (!m) return;
  if (!isItemPlayable(m)) {
    $("at").textContent = (m.photo ? "照片" : "原片 " + (m.first / 30).toFixed(1) + " / " + (m.last / 30).toFixed(1) + " s") + " · " + (stateLabelOf(m) || "准备中");
  } else {
    $("at").textContent = m.photo
      ? "照片 · " +
        (elapsed + (continuous ? clock() - since : 0)).toFixed(1) +
        " s"
      : "原片 " +
        anchor().from.toFixed(1) +
        " / " +
        (m.last / 30).toFixed(1) +
        " s" +
        (stageMediaState === "short" ? " · 短预览" : "");
  }
  $("play").textContent = continuous ? "暂停" : "连续看";
  if (m.photo && isItemPlayable(m) && continuous && elapsed + clock() - since >= 4) {
    elapsed = 4;
    select(pos + 1, true);
  }
  if (rec)
    $("timer").textContent =
      kind +
      " · " +
      (pausedAt === null ? "录制中" : "暂停中") +
      " " +
      time().toFixed(1) +
      " s";
}
function el(p, tag, text, fn) {
  const x = document.createElement(tag);
  x.textContent = text;
  if (fn) x.onclick = fn;
  p.append(x);
  return x;
}
function patchGalleryCard(i) {
  const slot = galleryCards[i], m = items[i];
  if (!slot || !m) return;
  slot.btn.setAttribute("aria-current", i === pos);
  if (m.poster) {
    if (slot.img.dataset.src !== m.poster) {
      slot.img.dataset.src = m.poster;
      slot.img.src = m.poster;
    }
    slot.img.hidden = false;
    slot.blank.hidden = true;
  } else {
    slot.img.hidden = true;
    slot.blank.hidden = false;
    slot.blank.textContent = stateLabelOf(m) || (m.photo ? "照片准备中" : "预览准备中");
  }
  const metaText =
    i +
    1 +
    "　" +
    (m.photo
      ? "照片"
      : ((m.last - m.first) / 30).toFixed(1) +
        " s" +
        (hasFilmSound(m) ? " · 成片原声" : (hasLocalSound(m) ? " · 本机有声" : "")));
  if (slot.meta.textContent !== metaText) slot.meta.textContent = metaText;
  if (isProgressiveMode() && m.state && m.state !== "ready") {
    slot.badge.hidden = false;
    slot.badge.className = "card-badge" + stateToneClass(m.state);
    slot.badge.textContent = stateLabelOf(m);
  } else {
    slot.badge.hidden = true;
  }
}
function updateGalleryActive() {
  const m = current();
  if (m) {
    const group = doc.groups[pos], label = doc.names[group] || "事件 " + group;
    $("current").textContent = label + "　" + (pos + 1) + " / " + items.length;
  }
  for (let i = 0; i < galleryCards.length; i++) {
    galleryCards[i].btn.setAttribute("aria-current", i === pos);
  }
}
function gallery() {
  const sig = JSON.stringify([doc.groups, doc.names, items.length]);
  if (galleryCards.length === items.length && sig === gallerySig) {
    updateGalleryActive();
    for (let i = 0; i < items.length; i++) patchGalleryCard(i);
    return;
  }
  gallerySig = sig;
  galleryCards = [];
  const g = $("gallery");
  g.replaceChildren();
  items.forEach((m, i) => {
    const group = doc.groups[i],
      label = doc.names[group] || "事件 " + group;
    if (i === pos)
      $("current").textContent = label + "　" + (i + 1) + " / " + items.length;
    if (group !== doc.groups[i - 1])
      el(g, "h2", label + " · " + (m.date ? m.date.slice(0, 10) : "时间待核"));
    const b = el(g, "button", "", () => {
      select(i, continuous);
      if (innerWidth < 950 && !window.studio) $("rail").open = false;
    });
    const thumb = el(b, "div", "");
    thumb.className = "card-thumb";
    const img = el(thumb, "img", "");
    const blank = el(thumb, "div", "");
    blank.className = "card-blank";
    const meta = el(b, "span", "");
    const badge = el(b, "span", "");
    badge.className = "card-badge";
    galleryCards.push({ btn: b, img, blank, meta, badge });
    patchGalleryCard(i);
  });
}
function add(a, text, more = {}) {
  let n = {
    round: doc.round,
    reply,
    media: a?.media ?? null,
    from: a?.from ?? null,
    to: null,
    text,
    kind: "文字",
    voice: null,
    decision: "note",
    uses: [],
    ...more,
  };
  n.scope = n.media ? (n.from == null ? "整条素材" : "时间定位") : "全片方向";
  reply = null;
  $("reply").textContent = "";
  change(() => doc.notes.push(n));
}
function retire(i) {
  heard.delete(i + 1);
  for (const c of doc.notes)
    if (c.derived === i + 1) {
      c.revoked = true;
      c.uses = [];
      c.decision = "note";
    }
}
function bind(n, a) {
  n.media = a.media;
  n.from = a.from;
  n.scope = a.from == null ? "整条素材" : "时间定位";
  n.decision = "note";
}
function position(log, t) {
  let a = log.filter((x) => x.at <= t).at(-1);
  if (!a) return null;
  let m = items.find((x) => x.id === a.media);
  if (!m) return null;
  return {
    media: a.media,
    from:
      a.from == null
        ? null
        : Math.min(m.last / 30, a.from + (a.playing ? (t - a.at) * a.rate : 0)),
  };
}
const cueNames = {
  expectation: "期待或等待",
  contrast: "可能的反差",
  taste: "味觉",
  memory: "回忆",
  question: "问题",
  emotion_hint: "情绪线索",
};
const actionNames = {
  silent: "保留并静音",
  anchor: "留作主线",
  detail: "作为补充",
  exclude: "禁用源片",
};
let heard = new Map();
async function signature(uri) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(uri),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
$("speech").onchange = async (e) => {
  try {
    const files = await Promise.all(
      [...e.target.files].map(async (f) => JSON.parse(await f.text())),
    );
    await importSpeech(files);
  }catch{message('无法读取识别结果。')}
  e.target.value="";
};
async function importSpeech(files){
  try{
    const t = files.find((x) => x.format === "narralens.transcript@1");
    const f = files.find((x) => x.format === "narralens.feedback@1");
    if (
      !t ||
      !f ||
      t.package !== f.package ||
      ![t, f].every(
        (x) => x.account === album.account && x.session === album.session,
      )
    )
      throw Error();
    const next = new Map();
    for (const r of t.records) {
      const n = doc.notes[r.note - 1];
      if (
        !n ||
        n.removed ||
        n.revoked ||
        (await signature(n.voice || n.screen)) !== r.sha256
      )
        throw Error();
      const rows = r.segments.map((s) => {
        const h = f.items.find(
          (x) =>
            x.id === s.id &&
            x.note === r.note &&
            x.start === s.start &&
            x.end === s.end,
        );
        if (!h || !Array.isArray(h.cues)) throw Error();
        return { s, h };
      });
      next.set(r.note, { rows, uri: n.voice || n.screen });
    }
    heard = next;
    paint();
    message("已载入本机识别。回听后再决定取舍，未授权任何原话入片。");
  } catch {
    message(
      "请同时选择同一轮的 transcript.json 与 feedback.json，核对原录制及撤回状态。",
    );
  }
}
function showSpeech(card, n, i, player) {
  const record = heard.get(i + 1);
  if (!record || record.uri !== (n.voice || n.screen) || n.revoked) return;
  if (!record.rows.length) el(card, "small", "未识别到可靠文字，请回听。");
  for (const { s, h } of record.rows) {
    const line = el(card, "div", "");
    el(line, "p", "待核 · " + s.text);
    el(line, "button", (s.start / 1000).toFixed(1) + " 秒 · 回听", () => {
      player.currentTime = s.start / 1000;
      player.play().catch(() => message("请手动播放"));
    });
    const a = h.source;
    const src = a && items.find((x) => x.id === a.media);
    el(
      line,
      "small",
      h.cues
        .map((c) => cueNames[c])
        .filter(Boolean)
        .join(" · "),
    );
    if (!src) {
      el(line, "small", "请核对这句话指的是哪一段。");
      continue;
    }
    el(line, "button", "查看对应画面", () => jump(a));
    if (!Object.hasOwn(actionNames, h.action)) continue;
    el(line, "button", "采用建议 · " + actionNames[h.action], () => {
      if (doc.notes[i] !== n || n.revoked) return;
      reply = i + 1;
      add(a, actionNames[h.action], {
        decision: h.action,
        kind: "听后取舍",
        derived: i + 1,
      });
    });
  }
}

function paint() {
  gallery();
  $("round").textContent = "第 " + doc.round + " 轮";
  $("undo").disabled = !stack.length;
  $("redo").disabled = !future.length;
  const panel = $("notes");
  panel.replaceChildren();
  let leads = [],
    details = [];
  doc.notes.forEach((n, i) => {
    if (n.removed) return;
    let card = el(panel, "article", ""),
      id = items.findIndex((m) => m.id === n.media);
    el(
      card,
      "small",
      "#" +
        (i + 1) +
        " · 第 " +
        n.round +
        " 轮 " +
        (n.reply ? " ↩ " + n.reply : "") +
        (n.revoked ? " · 已撤回" : ""),
    );
    if (id >= 0)
      el(
        card,
        "button",
        "片 " +
          (id + 1) +
          (n.from == null ? "" : " · " + n.from.toFixed(1) + "s"),
        () => jump(n),
      );
    else el(card, "small", n.external ? " · 未对齐" : " · 画面外");
    el(card, "p", n.text);
    if (n.voice || n.screen) {
      const player = el(card, n.screen ? "video" : "audio", "");
      player.controls = true;
      showSpeech(card, n, i, player);
      player.src = n.screen || n.voice;
      player.onplay = () => {
        v.pause();
        continuous = false;
      };
      if (n.trace?.length)
        el(card, "button", "回到录制时画面", () => {
          let a = position(n.trace, player.currentTime);
          if (a) jump(a);
          player.pause();
        });
      el(card, "button", "关联此刻与当前画面", () => {
        const point = anchor(),
          t = player.currentTime;
        change(() => {
          retire(i);
          bind(n, point);
          (n.anchors ??= []).push({ ...point, at: t });
        });
      });
      for (const point of n.anchors || [])
        el(card, "button", point.at.toFixed(1) + "s ↗", () => {
          player.currentTime = point.at;
          jump(point);
        });
    }
    const row = el(card, "div", "");
    row.className = "row";
    if (!n.revoked) {
      if (n.media && n.decision === "note" && n.text) {
        const hint = /不要用|禁止使用|整条删|误拍/.test(n.text)
          ? ["exclude", "禁用这条素材"]
          : /静音|去掉原声/.test(n.text)
            ? ["silent", "保留画面，关掉原声"]
            : /作为细节|补充画面|当作伏笔/.test(n.text)
              ? ["detail", "作为补充"]
              : /开头|最难忘|主线|最想留|最意外/.test(n.text)
                ? ["anchor", "留作主线"]
                : null;
        if (hint)
          el(card, "button", "建议 · " + hint[1] + "（点此采用）", () =>
            change(() => (n.decision = hint[0])),
          );
      }

      if (n.media) {
        let s = el(row, "select", "");
        s.ariaLabel = "素材取舍";
        for (const [key, label] of Object.entries({
          note: "仅作笔记",
          anchor: "留作主线",
          detail: "补充细节",
          silent: "保留并静音",
          exclude: "禁用源片",
        })) {
          let o = el(s, "option", label);
          o.value = key;
        }
        s.value = n.decision;
        s.onchange = () => change(() => (n.decision = s.value));
        if (["anchor", "silent"].includes(n.decision)) leads.push(i + 1);
        if (n.decision === "detail") details.push(i + 1);
      }
      el(row, "button", "续评", () => {
        reply = i + 1;
        $("reply").textContent = "回复 #" + reply;
        $("text").focus();
      });
      el(row, "button", "改字", () => {
        const a = el(card, "textarea", "");
        a.value = n.text;
        el(card, "button", "保存更正", () =>
          change(() => {
            retire(i);
            n.text = a.value;
            n.uses = [];
            n.decision = "note";
          }),
        );
        a.focus();
      });
      const rights = el(card, "details", "");
      el(rights, "summary", "用途 · " + (n.uses.join("、") || "仅本机理解"));
      for (const use of [
        "改写",
        "引用",
        ...(n.voice ? ["录音"] : []),
        ...(n.screen ? ["录屏画面", "录屏声音"] : []),
      ]) {
        const l = el(rights, "label", use);
        const c = el(l, "input", "");
        c.type = "checkbox";
        c.checked = n.uses.includes(use);
        c.onchange = () =>
          change(
            () =>
              (n.uses = c.checked
                ? [...n.uses, use]
                : n.uses.filter((x) => x !== use)),
            !c.checked,
          );
      }
      el(row, "button", "撤回", () => {
        change(() => {
          retire(i);
          n.revoked = true;
          n.uses = [];
          n.decision = "note";
        }, true);
        message("停用所有引用 #" + (i + 1) + " 的旧提案，重新导出取舍。");
      });
    }
    el(row, "button", "删除", () => {
      if (confirm("从当前手记删除这条记录及录制？旧备份仍需单独清理。"))
        change(
          () => (
            retire(i),
            (doc.notes[i] = {
              removed: true,
              round: n.round,
              scope: "全片方向",
              media: null,
              from: null,
              to: null,
              kind: "删除",
              text: "",
              voice: null,
              reply: null,
              decision: "note",
              uses: [],
            })
          ),
          true,
        );
    });
  });
  $("idea").textContent = leads.length
    ? "先沿着 #" +
      leads.join("、#") +
      " 回看。" +
      (details.length
        ? "可试着把 #" + details[0] + " 提前作伏笔，再看它是否改变理解。"
        : "先听原声，留意有没有值得停留的反应。")
    : "先保存回忆。暂时没有主线也可以停在这里。";
}
$("text").oninput = () => {
  if (!$("text").value) draft = null;
  else if (!draft) draft = { here: anchor(), last };
};
$("add").onclick = () => {
  let t = $("text").value.trim();
  if (!t) return;
  let key = $("target").value,
    a = (draft || { here: anchor(), last })[key];
  if (key === "last" && !a) return message("还没有上一条");
  add(a, t);
  draft = null;
  $("text").value = "";
  $("target").value = "here";
};
$("another").onclick = () => change(() => doc.round++);
$("undo").onclick = () => historyMove(stack, future);
$("redo").onclick = () => historyMove(future, stack);
$("prev").onclick = () => select(pos - 1, continuous);
$("next").onclick = () => select(pos + 1, continuous);
$("speed").onchange = () => (v.playbackRate = +$("speed").value);
$("play").onclick = () => {
  const m = current();
  if (!m) return;
  if (!isItemPlayable(m)) {
    if (isProgressiveMode()) queueAction("preview", m.id, pendingJumpSourceAt ?? m.first / 30);
    return message("当前条正在准备预览，请稍候或先看其他条");
  }
  if (m.photo) {
    if (continuous) elapsed += clock() - since;
    else {
      since = clock();
      if (elapsed >= 4) elapsed = 0;
    }
    continuous = !continuous;
    mark("photo");
  } else if (v.paused) v.play();
  else v.pause();
};
$("back").onclick = () => {
  if (!current().photo && isItemPlayable(current())) v.currentTime = Math.max(0, v.currentTime - 5);
};
$("full").onclick = () => {
  if (!rec) $("stage").requestFullscreen?.();
  else message("录制中保留控制栏");
};
$("rename").onclick = () => {
  if ($("tag").value.trim())
    change(() => (doc.names[doc.groups[pos]] = $("tag").value.trim()));
};
$("split").onclick = () =>
  change(() => {
    let old = doc.groups[pos],
      next = Math.max(...doc.groups) + 1;
    for (let i = pos; doc.groups[i] === old; i++) doc.groups[i] = next;
  });
$("merge").onclick = () => {
  if (pos)
    change(() => {
      let a = doc.groups[pos];
      doc.groups = doc.groups.map((g) => (g === a ? doc.groups[pos - 1] : g));
    });
};
for (const e of [
  "pause",
  "playing",
  "seeked",
  "seeking",
  "ratechange",
  "waiting",
  "loadedmetadata",
])
  v.addEventListener(e, () => {
    if (current().photo) return;
    if (e === "loadedmetadata") applyPendingSeek(mountSeq);
    if (e === "playing" && !boundedJump) continuous = true;
    if (e === "pause" && !v.ended && !v.seeking) continuous = false;
    mark(e);
  });
v.onended = () => {
  if (boundedJump || clipEndSource !== null || !continuous) {
    clipEndSource = null;
    boundedJump = false;
    continuous = false;
    v.pause();
    tick();
    return;
  }
  select(pos + 1, true);
};
function encode(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}
function release() {
  for (const s of streams) for (const t of s.getTracks()) t.stop();
  document.body.classList.remove("sharing");
  streams = [];
  rec = null;
  busy = false;
  $("recording").hidden = true;
  $("screen").disabled = $("voice").disabled = false;
}
async function start(screen) {
  if (busy) return;
  busy = true;
  $("screen").disabled = $("voice").disabled = true;
  try {
    const initial = anchor();
    if (screen) {
      document.body.classList.add("sharing");
      document
        .querySelectorAll("article audio,article video")
        .forEach((x) => x.pause());
      const video = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
        monitorTypeSurfaces: "exclude",
      });
      streams.push(video);
      const type = video.getVideoTracks()[0].getSettings().displaySurface;
      if (!["browser", "window"].includes(type)) throw Error("window");
    }
    if (!screen || $("mic").checked)
      streams.push(await navigator.mediaDevices.getUserMedia({ audio: true }));
    const input = new MediaStream(streams.flatMap((s) => s.getTracks()));
    if (input.getTracks().some((t) => t.readyState !== "live")) throw Error();
    const chunks = [];
    rec = new MediaRecorder(input);
    kind = screen ? ($("mic").checked ? "录屏与麦克风" : "仅录屏") : "麦克风";
    for (const track of input.getTracks())
      track.onended = () => {
        if (rec && rec.state !== "inactive") rec.stop();
      };
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    rec.onstop = async () => {
      const log = trace.slice(),
        type = rec.mimeType,
        label = kind;
      release();
      try {
        if (!chunks.length) throw Error();
        const uri = await encode(
          new Blob(chunks, { type: type.split(";")[0] }),
        );
        add(initial, label, {
          kind: label,
          trace: log,
          [screen ? "screen" : "voice"]: uri,
        });
        message("已保存到私人手记。播放到想回看的位置，再点回到录制时画面。");
      } catch {
        message("没有可保存的录制，请改用文字。");
      }
    };
    trace = [];
    delay = 0;
    pausedAt = null;
    zero = clock();
    rec.start(1000);
    mark("start");
    $("recording").hidden = false;
    $("pause").textContent = "暂停录制";
    tick();
  } catch {
    release();
    message("未获授权、未选窗口或设备不可用。仍可写字或导入本机文件。");
  }
}
$("voice").onclick = () => start(false);
$("screen").onclick = () => start(true);
$("pause").onclick = () => {
  if (rec.state === "recording") {
    mark("hold");
    pausedAt = clock();
    rec.pause();
    $("pause").textContent = "继续录制";
  } else if (rec.state === "paused") {
    delay += clock() - pausedAt;
    pausedAt = null;
    rec.resume();
    mark("resume");
    $("pause").textContent = "暂停录制";
  }
};
$("stop").onclick = () => {
  if (rec?.state !== "inactive") {
    mark("end");
    rec.stop();
  }
};
$("external").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  if (
    !/^(audio|video)\/(webm|mp4|mpeg|ogg|wav|x-wav|x-m4a|quicktime)$/.test(
      f.type,
    )
  )
    return message("请使用常规音视频文件");
  const key = f.type.startsWith("video") ? "screen" : "voice";
  add(null, "外部录制", {
    external: true,
    [key]: await encode(f),
    kind: "外录",
  });
  e.target.value = "";
};
function download(privateCopy) {
  const a = el(document.body, "a", "");
  const payload = privateCopy
    ? doc
    : {
        format: doc.format,
        account: album.account,
        session: album.session,
        round: doc.round,
        groups: doc.groups,
        names: {},
        notes: doc.notes.map(
          ({
            media,
            from,
            to,
            decision,
            revoked,
            removed,
            scope,
            round,
            reply,
          }) => ({
            media,
            from,
            to,
            decision,
            revoked,
            removed,
            scope,
            round,
            reply,
            kind: "取舍",
            text: "",
            voice: null,
          }),
        ),
      };
  a.download = privateCopy ? "private-notes.json" : "selection.json";
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(payload)], { type: "application/json" }),
  );
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
$("download").onclick = () => download(true);
$("handoff").onclick = () => download(false);
$("restore").onchange = async (e) => {
  try {
    const x = JSON.parse(await e.target.files[0].text());
    if (
      x.format !== doc.format ||
      x.session !== album.session ||
      x.account !== album.account ||
      !Number.isInteger(x.round) ||
      !Array.isArray(x.groups) ||
      x.groups.length !== items.length ||
      !x.groups.every(Number.isSafeInteger) ||
      !x.names ||
      !Array.isArray(x.notes) ||
      !x.notes.every(
        (n) =>
          Array.isArray(n.uses) &&
          (!n.media || items.some((m) => m.id === n.media)) &&
          [n.voice, n.screen].every(
            (u) => !u || /^data:(audio|video)\//.test(u),
          ) &&
          (n.from === null || Number.isFinite(n.from)) &&
          (!n.anchors || n.anchors.every((a) => Number.isFinite(a.at))),
      )
    )
      throw Error();
    if (
      !busy &&
      (!doc.notes.length ||
        confirm("用本册备份替换当前笔记？恢复的内容仅供本机理解。"))
    ) {
      for (const n of x.notes) n.uses = [];
      change(() => {
        heard.clear();
        doc = x;
        reply = null;
      }, true);
    }
  } catch {
    message("无法恢复，请核对账号、选集版本或备份格式。");
  }
};
function boot() {
  $("context").textContent =
    (album.fixture ? "合成示例 · " : "") +
    album.route.default.focus +
    "　/　" +
    items.length +
    " 条";
  if (innerWidth < 950 && !window.studio) $("rail").open = false;
  select(0);
  paint();
  setInterval(tick, 180);
  setInterval(() => mark("sample"), 400);
}
function init() {
  try {
    const req = indexedDB.open("nl-album-v1", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("sessions");
    req.onerror = () => {
      message("请用备份保存临时会话");
      boot();
    };
    req.onsuccess = () => {
      db = req.result;
      const r = db
        .transaction("sessions")
        .objectStore("sessions")
        .get(album.session);
      r.onsuccess = () => {
        if (r.result) {
          doc = r.result;
          $("saved").textContent = "已接续本机手记";
        }
        boot();
      };
      r.onerror = boot;
    };
  } catch {
    boot();
  }
}
window.onbeforeunload = (e) => {
  if (busy) {
    e.preventDefault();
    e.returnValue = "";
  }
};
let syncQueue=Promise.resolve();
async function localCall(name,data){
 const r=await fetch(name,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{});
 if(!r.ok)throw Error('local');
 return r.json();
}
function storeStudio(){
 const version=++revision;
 const snapshot=structuredClone(doc);
 snapshot.cursor=anchor();
 const digest=snapshot.notes.map(n=>[n.voice||n.screen,n.revoked,n.removed]);
 $("saved").textContent="正在保存…";
 syncQueue=syncQueue.catch(()=>{}).then(async()=>{
  await localCall('notes',snapshot);
  if(version===revision)$('saved').textContent='已保存到本机';
 }).catch(()=>{$('saved').textContent='保存失败，请备份';});
 const pending=digest.some(([u,revoked,removed],i)=>u&&!revoked&&!removed&&heard.get(i+1)?.uri!==u);
 if(pending) syncQueue.then(()=>{if(version===revision)listenStudio(version);});
}
async function listenStudio(version,retry=false){
 message('正在本机识别，仍可继续回看。');
 try{
  const files=await localCall('listen',{retry});
  if(version!==revision)return;
  await importSpeech(files);
  if(!files[0].records.some(r=>r.segments.length))message('未识别到可核对的话。原录音已保留，可重试或改写文字。');
 }catch{if(version===revision)message('识别暂不可用，请回听或稍后重试。');}
}
async function restoreStudio(){
 document.body.classList.add('in-studio');
 const nd=$('notesDrawer');if(nd)nd.open=false;
 $('context').parentElement.querySelector('b').hidden=true;
 $('speech').closest('details').querySelector('summary').textContent='高级 · 备份与恢复';
 $('speech').parentElement.hidden=true;
 $('handoff').hidden=true;
 const button=el($('voice').parentElement,'button','重试识别',()=>listenStudio(revision,true));
 button.id='retrySpeech';
 try{
  const x=await localCall('notes');
  if(x.doc)doc=x.doc;
  boot();
  if(doc.cursor)jump(doc.cursor);
  $('saved').textContent='本机自动保存';
  const noteCnt=doc.notes.filter(n=>!n.removed).length;
  if($('notesDrawerSum'))$('notesDrawerSum').textContent='手记与录音'+(noteCnt?' ('+noteCnt+')':'');
  if(x.files?.length)await importSpeech(x.files);
  else if(doc.notes.some(n=>!n.removed&&!n.revoked&&(n.voice||n.screen)))listenStudio(revision);
 }catch{message('无法打开已存手记，请刷新后重试。');}
}

if(window.studio)restoreStudio();else init();

async function queueAction(op, itemId, atSec) {
  try {
    if (window.parent && window.parent !== window && typeof window.parent.studioQueueAction === "function") {
      const q = await window.parent.studioQueueAction(op, itemId, atSec);
      if (q) applyQueueSnapshot(q);
      return q;
    }
    const projId = album?.project || album?.id;
    if (!projId) return null;
    const payload = { id: projId, op };
    if (itemId != null && itemId !== "") payload.item = itemId;
    if (atSec != null && Number.isFinite(Number(atSec))) payload.at = Number(atSec);
    const r = await fetch("../../desk/queue", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
    });
    if (!r.ok) throw Error("queue");
    const q = await r.json();
    applyQueueSnapshot(q);
    return q;
  } catch {
    message("队列操作暂不可用，请稍后重试。");
    return null;
  }
}

function renderQueuePanel() {
  const box = $("queueBox");
  if (!box) return;
  if (!progQueue) {
    box.hidden = true;
    return;
  }
  const list = items;
  let ready = 0, working = 0, shortN = 0, queued = 0, failed = 0, cancelled = 0, offline = 0;
  for (const m of list) {
    if (m.state === "ready" || (!m.state && isItemPlayable(m))) ready++;
    else if (m.state === "working") working++;
    else if (m.state === "short") shortN++;
    else if (m.state === "queued") queued++;
    else if (m.state === "failed") failed++;
    else if (m.state === "cancelled") cancelled++;
    else if (m.state === "offline") offline++;
  }
  const unfinished = working + shortN + queued + failed + cancelled + offline;
  if (!progQueue.active && !progQueue.paused && unfinished === 0 && !box.open) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const parts = ["后台准备：已就绪 " + ready + "/" + list.length];
  if (progQueue.verifying) parts.push("正在校验 " + progQueue.verifying + " 条原片，可回看和标记");
  if (working) parts.push("进行中 " + working);
  if (shortN) parts.push("短预览 " + shortN);
  if (queued) parts.push("排队 " + queued);
  if (failed) parts.push("失败 " + failed);
  if (progQueue.paused) parts.push("已暂停");
  $("queueSummaryText").textContent = parts.join(" · ");
  $("queueFill").style.width = (list.length ? Math.round((ready / list.length) * 100) : 0) + "%";
  const tBtn = $("queueToggleAll");
  tBtn.textContent = progQueue.paused ? "继续全部" : "暂停全部";
  tBtn.hidden = !progQueue.paused && !queued && !working && !shortN;
  $("queueMeta").textContent = "逐条可优先、暂停、取消或重试；原片只读，播放与草稿不受打断。";
  $("queueFilterBtn").textContent = queueShowAll ? "只看未完成" : "显示全部 (" + list.length + ")";

  const qList = $("queueList");
  qList.replaceChildren();
  const shown = [];
  list.forEach((m, i) => {
    const isDone = m.state === "ready" || (!m.state && isItemPlayable(m));
    if (!queueShowAll && isDone) return;
    shown.push({ m, i });
  });
  if (!shown.length) {
    el(qList, "small", "全部素材已就绪。");
    return;
  }
  shown.forEach(({ m, i }) => {
    const row = el(qList, "div", "");
    row.className = "q-row" + (m.state === "failed" || m.state === "offline" ? " is-err" : "");
    const name = el(row, "span", "#" + (i + 1) + " " + (m.label || m.id));
    name.className = "q-name";
    const st = el(row, "span", stateLabelOf(m) + (m.engine ? " · " + m.engine : ""));
    st.className = "prog-pill" + stateToneClass(m.state);
    if (m.state === "queued") {
      el(row, "button", "短预览", () => { select(i, true); });
      el(row, "button", "优先", () => queueAction("priority", m.id));
      el(row, "button", "取消", () => queueAction("cancel", m.id));
    } else if (m.state === "working") {
      el(row, "button", progQueue.paused ? "继续" : "暂停", () => queueAction(progQueue.paused ? "resume" : "pause", m.id));
      el(row, "button", "取消", () => queueAction("cancel", m.id));
    } else if (m.state === "short") {
      el(row, "button", "查看", () => select(i, false));
      el(row, "button", "优先完整", () => queueAction("priority", m.id));
      el(row, "button", "取消", () => queueAction("cancel", m.id));
    } else if (m.state === "failed" || m.state === "cancelled") {
      el(row, "button", "重试", () => queueAction("retry", m.id));
    } else if (m.state === "ready") {
      el(row, "button", "查看", () => select(i, false));
    }
    qList.append(row);
  });
}

function applyQueueSnapshot(q) {
  if (!q || typeof q !== "object" || !Array.isArray(q.items)) return;
  progQueue = q;
  const n = Math.min(items.length, q.items.length);
  for (let i = 0; i < n; i++) {
    const inc = q.items[i];
    if (!inc || typeof inc !== "object") continue;
    const target = items[i];
    const prevUrl = target.url || "";
    const prevState = target.state || "";
    Object.assign(target, inc);
    patchGalleryCard(i);

    if (i === pos) {
      const nowUrl = target.url || "";
      const nowState = target.state || "";
      const nowOffset = mediaOffset(target);
      if (!stageMediaUrl && nowUrl) {
        // Was waiting on unready media -> auto-mount without losing intended sourceAt
        const desiredSrc = pendingJumpSourceAt !== null ? pendingJumpSourceAt : (target.first / 30);
        const localSeek = Math.max(0, desiredSrc - target.first / 30 - nowOffset);
        mountCurrentMedia(target, pendingJumpAutoPlay || continuous || nowState === "short", localSeek, desiredSrc);
        message(nowState === "short" ? "短预览已就绪，后台仍在补全完整版。" : "当前素材已就绪。");
      } else if (pendingTargetUncovered && nowUrl && (nowUrl !== stageMediaUrl || nowOffset !== stageMediaOffset || nowState === "ready")) {
        // Short proxy previously did not cover target source time -> mount newly arrived covering proxy/full version
        const desiredSrc = pendingJumpSourceAt !== null ? pendingJumpSourceAt : (target.first / 30);
        const localSeek = Math.max(0, desiredSrc - target.first / 30 - nowOffset);
        mountCurrentMedia(target, pendingJumpAutoPlay, localSeek, desiredSrc);
        if (!pendingTargetUncovered) {
          message(nowState === "ready" ? "完整预览已就绪，已定位到目标时刻。" : "已切到目标时刻短预览。");
        }
      } else if (stageMediaUrl && nowUrl && stageMediaUrl !== nowUrl && nowState === "ready") {
        // Upgraded from short preview to full proxy -> NEVER interrupt active playback!
        if (v.paused && v.currentTime < 0.05 && !rec && !target.photo) {
          const desiredSrc = pendingJumpSourceAt !== null ? pendingJumpSourceAt : (target.first / 30 + stageMediaOffset);
          mountCurrentMedia(target, false, Math.max(0, desiredSrc - target.first / 30), desiredSrc);
        } else {
          upgradeReadyForPos = pos;
          updateStageMetaUI(target);
        }
      } else if (!stageMediaUrl && !nowUrl && prevState !== nowState) {
        renderStageEmpty(target);
        updateStageMetaUI(target);
      } else if (prevState !== nowState || prevUrl !== nowUrl) {
        updateStageMetaUI(target);
      }
    }
  }
  renderQueuePanel();
  tick();
}

$("queueToggleAll")?.addEventListener("click", (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (!progQueue) return;
  queueAction(progQueue.paused ? "resume" : "pause");
});
$("queueFilterBtn")?.addEventListener("click", () => {
  queueShowAll = !queueShowAll;
  renderQueuePanel();
});
$("stagePriorityBtn")?.addEventListener("click", () => {
  const m = current();
  if (m) queueAction("priority", m.id);
});
$("upgradeBtn")?.addEventListener("click", () => {
  const m = current();
  if (!m || !isItemPlayable(m)) return;
  const srcAt = anchor().from ?? m.first / 30;
  const wasPlaying = !v.paused;
  mountCurrentMedia(m, wasPlaying, Math.max(0, srcAt - m.first / 30 - mediaOffset(m)), srcAt);
  message("已切换到完整预览（" + srcAt.toFixed(1) + " s）。");
});

window.albumApplyQueue = applyQueueSnapshot;

if (window.studio) {
  window.recordingActive = () => busy;
  window.studioPause = () => {
    mountSeq++;
    pendingSeek = null;
    clipEndSource = null;
    boundedJump = false;
    continuous = false;
    document.querySelectorAll("video,audio").forEach(x => x.pause());
  };
}

if (window.studio) {
  window.directorAnchor = () => ({id:current().id, at:anchor().from??0, previous:last?.media});
  window.directorJump = (ref,pause) => {
    const i=items.findIndex(m=>m.id===ref.id);
    if(i<0)return;
    if(pause){window.studioPause();return}
    const m = items[i];
    const baseStart = (Number(m.first) || 0) / 30;
    const baseEnd = (Number(m.last) || 0) / 30;
    const rawStart = ref.start != null && Number.isFinite(Number(ref.start)) ? Number(ref.start) : baseStart;
    const startSrc = Math.max(baseStart, Math.min(baseEnd, rawStart));
    const hasEnd = !m.photo && ref.end != null && Number.isFinite(Number(ref.end)) && Number(ref.end) > startSrc;
    const endSrc = hasEnd ? Math.min(baseEnd, Number(ref.end)) : null;
    const localOffset = Math.max(0, startSrc - baseStart - mediaOffset(m));
    select(i, true, localOffset, startSrc, hasEnd ? { bounded: true, endSource: endSrc } : null);
  };
}
