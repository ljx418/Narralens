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
  return {
    media: m.id,
    from: m.photo ? null : Math.min(m.last / 30, m.first / 30 + v.currentTime),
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
  select(i, false, (a.from ?? 0) - items[i].first / 30);
}
let clipEnd=null;
v.addEventListener('timeupdate',()=>{
 if(clipEnd!==null && v.currentTime>=clipEnd){clipEnd=null;continuous=false;v.pause()}
});
function select(i, go = false, offset = 0) {
  clipEnd=null;
  if (i < 0 || i >= items.length) {
    continuous = false;
    return;
  }
  if (i !== pos) last = anchor();
  v.pause();
  pos = i;
  continuous = go;
  elapsed = 0;
  since = clock();
  const m = current();
  v.hidden = m.photo;
  $("photo").hidden = !m.photo;
  v.removeAttribute("src");
  v.load();
  if (m.photo) $("photo").src = m.url;
  else {
    v.src = m.url;
    v.currentTime = Math.max(0, offset);
    v.playbackRate = +$("speed").value;
    if (go)
      v.play().catch(() => {
        continuous = false;
        message("点播放继续");
      });
  }
  mark("switch");
  gallery();
  tick();
}
function tick() {
  let m = current();
  $("at").textContent = m.photo
    ? "照片 · " +
      (elapsed + (continuous ? clock() - since : 0)).toFixed(1) +
      " s"
    : "原片 " +
      anchor().from.toFixed(1) +
      " / " +
      (m.last / 30).toFixed(1) +
      " s";
  $("play").textContent = continuous ? "暂停" : "连续看";
  if (m.photo && continuous && elapsed + clock() - since >= 4) {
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
function gallery() {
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
      if (innerWidth < 950) $("rail").open = false;
    });
    b.setAttribute("aria-current", i === pos);
    el(b, "img", "").src = m.poster;
    el(
      b,
      "span",
      i +
        1 +
        "　" +
        (m.photo
          ? "照片"
          : ((m.last - m.first) / 30).toFixed(1) +
            " s" +
            (m.sound ? " · 原声" : "")),
    );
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
  if (current().photo) {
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
  if (!current().photo) v.currentTime = Math.max(0, v.currentTime - 5);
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
    if (e === "playing") continuous = true;
    if (e === "pause" && !v.ended && !v.seeking) continuous = false;
    mark(e);
  });
v.onended = () => select(pos + 1, true);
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
  if (innerWidth < 950) $("rail").open = false;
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
  if(x.files?.length)await importSpeech(x.files);
  else if(doc.notes.some(n=>!n.removed&&!n.revoked&&(n.voice||n.screen)))listenStudio(revision);
 }catch{message('无法打开已存手记，请刷新后重试。');}
}

if(window.studio)restoreStudio();else init();

if (window.studio) {
  window.recordingActive = () => busy;
  window.studioPause = () => {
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
    select(i,true,Math.max(0,(ref.start??0)-items[i].first/30));
    if(!items[i].photo && ref.end<items[i].last/30)clipEnd=ref.end-items[i].first/30;
  };
}
