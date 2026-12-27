(() => {
  'use strict';
  if (window.dirUI) return;
  const CSS = `
body.director-open{padding-right:340px}
#nl-dir,#nl-dir *{box-sizing:border-box}
#nl-dir{position:fixed;top:0;right:0;bottom:0;width:340px;z-index:9990;display:flex;flex-direction:column;background:#f7f4ec;color:#232824;border-left:1px solid #d9d2c3;box-shadow:-4px 0 20px rgba(24,36,28,.08);font:13px/1.45 system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif}
#nl-dir.nl-hide,#nl-tab.nl-hide,.nl-hide{display:none!important}
#nl-tab{position:fixed;right:14px;bottom:18px;z-index:9990;display:flex;align-items:center;gap:6px;padding:8px 14px;border:1px solid #1f4e3d;border-radius:999px;background:#1f4e3d;color:#f7f4ec;font:600 13px/1 system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(20,46,35,.22)}
.nl-hd,.nl-bar,.nl-row,.nl-sug{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.nl-hd{justify-content:space-between;padding:9px 11px;background:#efeae0;border-bottom:1px solid #d9d2c3}
.nl-ttl{font-weight:700;color:#1f4e3d;font-size:14px}
.nl-mode{font-size:11px;padding:1px 6px;border-radius:4px;background:#e3ece6;color:#1f4e3d}
.nl-btn{padding:4px 8px;border:1px solid #cfc7b6;border-radius:6px;background:#fffdf8;color:#232824;font:inherit;font-size:12px;cursor:pointer;user-select:none;touch-action:none}
.nl-btn:hover:not(:disabled){border-color:#1f4e3d;color:#1f4e3d}
.nl-btn:disabled{opacity:.45;cursor:not-allowed}
.nl-pri{background:#1f4e3d;border-color:#1f4e3d;color:#f7f4ec}
.nl-pri:hover:not(:disabled){background:#173c2f;color:#fff}
.nl-dan{border-color:#b8423b;color:#a6322d;background:#fdf3f2}
.nl-rec{background:#a6322d;border-color:#a6322d;color:#fff}
.nl-st{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 11px;background:#f2ede2;border-bottom:1px solid #dfd8c9;font-size:12px;color:#555d56}
.nl-plan{border-bottom:1px solid #d9d2c3;background:#fbf9f3}
.nl-plan summary{padding:6px 11px;cursor:pointer;font-weight:600;color:#1f4e3d;font-size:12px;user-select:none}
.nl-plist{max-height:126px;overflow:auto;padding:0 10px 7px;display:flex;flex-direction:column;gap:4px}
.nl-pitem{display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%;text-align:left;padding:5px 8px;border:1px solid #e2dccf;border-radius:6px;background:#fffdf8;color:#232824;font:inherit;font-size:12px;cursor:pointer}
.nl-pitem:hover{border-color:#1f4e3d;background:#edf3ef}
.nl-rev{justify-content:space-between;padding:6px 11px;background:#f5f1e6;border-bottom:1px solid #d9d2c3;font-size:12px;color:#59615a}
.nl-tm{font-variant-numeric:tabular-nums;color:#626b63;font-size:11px;white-space:nowrap}
.nl-mute{font-size:10px;padding:0 4px;border-radius:3px;background:#efe6d8;color:#7a5628}
.nl-log{flex:1;overflow:auto;padding:10px 11px;display:flex;flex-direction:column;gap:8px}
.nl-msg{padding:8px 10px;border-radius:8px;white-space:pre-wrap;word-break:break-word;max-width:94%}
.nl-u{align-self:flex-end;background:#1f4e3d;color:#f7f4ec}
.nl-a{align-self:flex-start;background:#fffdf8;border:1px solid #dfd8c9;color:#232824}
.nl-empty{margin:auto;text-align:center;color:#737a73;font-size:12px;padding:16px 8px}
.nl-foot{position:relative;padding:8px 10px 10px;background:#efeae0;border-top:1px solid #d9d2c3;display:flex;flex-direction:column;gap:6px}
.nl-chip-s{padding:2px 7px;border:1px solid #d3cbb9;border-radius:999px;background:#fbf9f3;color:#475249;font-size:11px;cursor:pointer}
.nl-chip-s:hover{border-color:#1f4e3d;color:#1f4e3d}
.nl-picks{display:flex;flex-wrap:wrap;gap:4px}
.nl-pill{display:inline-flex;align-items:center;gap:3px;padding:2px 6px;border:1px solid #1f4e3d;border-radius:6px;background:#e6f0ea;color:#193e30;font-size:11px}
.nl-pill input{width:44px;padding:1px 3px;border:1px solid #bfd0c6;border-radius:4px;background:#fffdf8;color:#232824;font-size:11px;font-variant-numeric:tabular-nums}
.nl-x{border:none;background:none;color:inherit;cursor:pointer;padding:0 2px;font-weight:700}
.nl-pop{position:absolute;left:10px;right:10px;bottom:100%;margin-bottom:6px;max-height:220px;display:flex;flex-direction:column;background:#fffdf8;border:1px solid #c9c0ae;border-radius:8px;box-shadow:0 -6px 20px rgba(24,36,28,.14);overflow:hidden;z-index:10}
.nl-pop input[type=search]{width:100%;padding:7px 9px;border:none;border-bottom:1px solid #e3ddd0;background:#fbf9f3;font:inherit;outline:none}
.nl-rlist{overflow:auto;padding:4px}
.nl-ritem{display:flex;align-items:center;gap:6px;padding:5px 6px;border-radius:6px;cursor:pointer;font-size:12px}
.nl-ritem:hover{background:#edf3ef}
.nl-ritem img{width:34px;height:22px;object-fit:cover;border-radius:3px;background:#e5dfd2;flex-shrink:0}
.nl-ta{width:100%;min-height:56px;max-height:110px;resize:vertical;padding:7px 9px;border:1px solid #cfc7b6;border-radius:7px;background:#fffdf8;color:#232824;font:inherit;outline:none}
.nl-ta:focus{border-color:#1f4e3d}
.nl-anc{font-size:11px;color:#5b665d;display:flex;align-items:center;gap:4px}
.nl-grow{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media (max-width:900px){body.director-open{padding-right:0}#nl-dir{top:auto;left:0;right:0;bottom:0;width:100%;height:49vh;max-height:49vh;border-left:none;border-top:1px solid #cfc7b6;border-radius:14px 14px 0 0;box-shadow:0 -6px 24px rgba(24,36,28,.16)}#nl-tab{left:12px;right:12px;bottom:10px;justify-content:center}}`;
  const el = (t, c, txt) => { const n = document.createElement(t); if (c) n.className = c; if (txt != null) n.textContent = String(txt); return n; };
  const fmt = (s) => { if (s == null || !Number.isFinite(+s)) return '--:--'; const v = Math.max(0, +s); return `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`; };
  const host = () => window.dirHost || {};
  const safePoster = (p) => (typeof p === 'string' && /^album\/[a-f0-9]+\/[a-f0-9-]+\.jpg$/.test(p) ? p.trim() : '');
  const newDraft = () => ({ text: '', picked: new Map(), anchor: null });
  const style = el('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const drafts = new Map();
  let cur = null, collapsed = false, busy = false, pickerOpen = false, reqSeq = 0, lastLen = -1;
  let draft = newDraft(), rec = null, stream = null, wantRec = false, recAbort = false, recChunks = [], recAnchor = null;
  const panel = el('aside', 'nl-hide');
  panel.id = 'nl-dir';
  panel.setAttribute('aria-label', '导演交流面板');
  const tab = el('button', 'nl-hide', '导演台 · 展开');
  tab.id = 'nl-tab';
  tab.type = 'button';
  const hd = el('div', 'nl-hd');
  const hdL = el('div', 'nl-row');
  const modeEl = el('span', 'nl-mode');
  hdL.append(el('span', 'nl-ttl', '导演台'), modeEl);
  const hdR = el('div', 'nl-row');
  const mkBtn = (txt, cls, fn) => { const b = el('button', `nl-btn${cls ? ' ' + cls : ''}`, txt); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; };
  const bLink = mkBtn('外链', '', () => run('link', {}));
  const bUndo = mkBtn('撤销', '', () => run('undo', {}));
  const bRedo = mkBtn('恢复', '', () => run('redo', {}));
  const bFold = mkBtn('收起', '', () => { collapsed = true; syncOpen(); });
  hdR.append(bLink, bUndo, bRedo, bFold);
  hd.append(hdL, hdR);
  const stBar = el('div', 'nl-st nl-hide');
  const stTxt = el('span', 'nl-grow');
  const bCancel = mkBtn('中断', 'nl-dan', handleCancel);
  stBar.append(stTxt, bCancel);
  const planBox = el('details', 'nl-plan');
  planBox.open = innerWidth > 900;
  const planSum = el('summary', '', '分镜顺序预览');
  const planList = el('div', 'nl-plist');
  planBox.append(planSum, planList);
  const revBar = el('div', 'nl-bar nl-rev');
  const revTxt = el('span', 'nl-grow');
  const bRender = mkBtn('确认导出', 'nl-pri', () => cur && run('render', { revision: cur.revision || '' }));
  revBar.append(revTxt, bRender);
  const logEl = el('div', 'nl-log');
  const foot = el('div', 'nl-foot');
  const pop = el('div', 'nl-pop nl-hide');
  const popSearch = el('input');
  popSearch.type = 'search';
  popSearch.placeholder = '搜索片段或编号…';
  const popList = el('div', 'nl-rlist');
  pop.append(popSearch, popList);
  const sugRow = el('div', 'nl-sug');
  ['试剪','作为开头','去掉原声','剪短一秒'].forEach((s) => {
    const c = el('button', 'nl-chip-s', s);
    c.type = 'button';
    c.addEventListener('click', () => {
      freezeAnchor(false);
      ta.value = ta.value ? `${ta.value.trimEnd()} ${c.textContent}` : c.textContent;
      draft.text = ta.value;
      ta.focus();
    });
    sugRow.appendChild(c);
  });
  const ancRow = el('div', 'nl-anc nl-hide');
  const ancTxt = el('span', 'nl-grow');
  const ancClr = el('button', 'nl-x', '×');
  ancClr.type = 'button';
  ancClr.title = '清除冻结锚点';
  ancClr.addEventListener('click', () => { draft.anchor = null; renderAnchor(); });
  ancRow.append(ancTxt, ancClr);
  const picksEl = el('div', 'nl-picks');
  const ta = el('textarea', 'nl-ta');
  ta.placeholder = '输入想法，输入 @ 引用素材，或按住说话…';
  const actRow = el('div', 'nl-row');
  const bAt = mkBtn('@ 引用', '', () => setPicker(!pickerOpen, true));
  const bVoice = mkBtn('按住说话', '');
  const retryVoice=mkBtn('重试识别','nl-hide',()=>{if(draft.recording)decodeVoice(draft.recording)});
  function decodeVoice(uri){
    draft.recording=uri;
    retryVoice.classList.remove('nl-hide');
    run('voice',{uri,anchor:draft.anchor},res=>{
      if(!res?.transcript)return;
      draft.recording=null;
      retryVoice.classList.add('nl-hide');
      ta.value=(ta.value.trimEnd()+' '+res.transcript).trim();
      draft.text=ta.value;ta.focus();
    });
  }
  const bSend = mkBtn('发送', 'nl-pri', sendChat);
  actRow.append(bAt, bVoice, retryVoice, el('span', 'nl-grow'), bSend);
  foot.append(pop, sugRow, ancRow, picksEl, ta, actRow);
  panel.append(hd, stBar, planBox, revBar, logEl, foot);
  document.body.append(panel, tab);
  function syncOpen() {
    const show = Boolean(cur);
    panel.classList.toggle('nl-hide', !show || collapsed);
    tab.classList.toggle('nl-hide', !show || !collapsed);
    document.body.classList.toggle('director-open', show && !collapsed);
  }
  function setStatus(msg, showCancel) {
    stTxt.textContent = msg || '';
    bCancel.classList.toggle('nl-hide', !showCancel);
    stBar.classList.toggle('nl-hide', !msg && !showCancel);
  }
  function syncBusy() {
    [bLink, bUndo, bRedo, bRender, bSend].forEach((b) => { b.disabled = busy || (b === bRender && !cur?.revision); });
    bVoice.disabled = busy;
  }
  function freezeAnchor(force) {
    if (draft.anchor && !(force && !draft.text.trim())) return;
    const a = host().anchor && host().anchor();
    if (a && a.id != null) draft.anchor = {...a};
    renderAnchor();
  }
  function renderAnchor() {
    const a = draft.anchor;
    ancRow.classList.toggle('nl-hide', !a);
    if (a) ancTxt.textContent = `起说位置 · ${cur?.refs?.find(r=>r.id===a.id)?.label || '当前段'} @ ${fmt(a.at)}`;
  }
  function renderPlan() {
    const plan = Array.isArray(cur?.plan) ? cur.plan : [];
    planSum.textContent = `分镜顺序预览 (${plan.length})`;
    planList.textContent = '';
    if (!plan.length) { planList.appendChild(el('div', 'nl-tm', '暂无分镜方案')); return; }
    plan.forEach((it, i) => {
      const b = el('button', 'nl-pitem');
      b.type = 'button';
      const l = el('span', 'nl-grow', `${i + 1}. ${it.label || it.id}`);
      const r = el('span', 'nl-row');
      if (it.mute) r.appendChild(el('span', 'nl-mute', '静音'));
      r.appendChild(el('span', 'nl-tm', `${fmt(it.start)}-${fmt(it.end)}`));
      b.append(l, r);
      b.addEventListener('click', () => host().jump && host().jump(it));
      planList.appendChild(b);
    });
  }
  function renderDialog(forceScroll) {
    const list = Array.isArray(cur?.dialog) ? cur.dialog : [];
    logEl.textContent = '';
    if (!list.length) logEl.appendChild(el('div', 'nl-empty', '可直接说一句念头，或点 @ 引用镜头与时码区间。'));
    list.forEach((d) => {
      if (d?.user) logEl.appendChild(el('div', 'nl-msg nl-u', d.user));
      if (d?.answer) logEl.appendChild(el('div', 'nl-msg nl-a', d.answer));
    });
    if (forceScroll || list.length !== lastLen) logEl.scrollTop = logEl.scrollHeight;
    lastLen = list.length;
  }
  function renderChips() {
    picksEl.textContent = '';
    draft.picked.forEach((p, id) => {
      const pill = el('span', 'nl-pill');
      const nm = el('button', 'nl-x', `@${p.label}`);
      nm.type = 'button';
      nm.addEventListener('click', () => host().jump && host().jump(p));
      const mkNum = (k, lbl) => {
        const inp = el('input');
        inp.type = 'number'; inp.step = '0.5'; inp.min = '0'; inp.setAttribute('aria-label', lbl);
        inp.value = p[k] ?? '';
        inp.addEventListener('input', () => { p[k] = inp.value === '' ? '' : +inp.value; });
        return inp;
      };
      const rm = el('button', 'nl-x', '×');
      rm.type = 'button';
      rm.addEventListener('click', () => { draft.picked.delete(id); renderChips(); if (pickerOpen) renderPicker(); });
      pill.append(nm, mkNum('start', '起始秒'), el('span', '', '-'), mkNum('end', '结束秒'), rm);
      picksEl.appendChild(pill);
    });
  }
  function renderPicker() {
    const q = popSearch.value.trim().toLowerCase();
    const refs = (Array.isArray(cur?.refs) ? cur.refs : []).filter((r) => !q || `${r.label || ''} ${r.id || ''}`.toLowerCase().includes(q));
    (cur.plan||[]).filter(shot=>!shot.id.startsWith('idea')).forEach((shot,i)=>{
      const label='第'+(i+1)+'镜 · '+shot.label;
      if(!q||label.toLowerCase().includes(q))refs.push({...shot,label});
    });
    popList.textContent = '';
    if (!refs.length) { popList.appendChild(el('div', 'nl-tm', '无匹配素材')); return; }
    refs.forEach((r) => {
      const row = el('div', 'nl-ritem');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = draft.picked.has(r.id);
      const src = safePoster(r.poster);
      if (src) { const img = el('img'); img.src = src; img.alt = ''; row.appendChild(img); }
      const info = el('span', 'nl-grow', r.label || r.id);
      const tm = el('span', 'nl-tm', `${fmt(r.start)}-${fmt(r.end)}`);
      const jp = mkBtn('跳', '', (e) => { e.stopPropagation(); host().jump && host().jump(r); });
      const toggle = () => {
        if (draft.picked.has(r.id)) draft.picked.delete(r.id);
        else draft.picked.set(r.id, { id: r.id, label: r.label || r.id, start: r.start, end: r.end });
        cb.checked = draft.picked.has(r.id);
        renderChips();
      };
      cb.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
      row.addEventListener('click', toggle);
      row.prepend(cb); row.append(info, tm, jp);
      popList.appendChild(row);
    });
  }
  function setPicker(open, focusSearch) {
    pickerOpen = open;
    pop.classList.toggle('nl-hide', !open);
    if (open) { renderPicker(); if (focusSearch) popSearch.focus(); }
  }
  async function run(action, payload, onOk) {
    if (busy || !host().request) return;
    const seq = ++reqSeq;
    busy = true; syncBusy(); setStatus('处理中…', true);
    try {
      const res = await host().request(action, payload);
      if (seq !== reqSeq) return;
      busy = false; syncBusy(); setStatus(res?.message || '', false);
      if (onOk) onOk(res);
    } catch (err) {
      if (seq !== reqSeq) return;
      busy = false; syncBusy(); setStatus(err?.message || '操作失败', false);
    }
  }
  function sendChat() {
    const raw = ta.value, text = raw.trim();
    if (!text && !draft.picked.size) return;
    freezeAnchor(false);
    const refs = [...draft.picked.values()].map((p) => {
      const o = { id: p.id };
      if (p.start !== '' && p.start != null && Number.isFinite(+p.start)) o.start = +p.start;
      if (p.end !== '' && p.end != null && Number.isFinite(+p.end)) o.end = +p.end;
      return o;
    });
    const payload = { text: text.replace(/^@+/, "").trim() || "播放", refs, anchor: draft.anchor };
    setPicker(false);
    run('chat', payload, () => {
      if (ta.value === raw) { ta.value = ''; draft.text = ''; }
      draft.picked.clear(); draft.anchor = null; renderChips(); renderAnchor();
    });
  }
  function stopTracks() { if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; } }
  function abortRec() {
    wantRec = false; recAbort = true;
    if (rec && rec.state !== 'inactive') rec.stop();
    stopTracks(); rec = null;
    bVoice.classList.remove('nl-rec'); bVoice.textContent = '按住说话';
  }
  async function handleCancel() {
    const wasBusy = busy;
    reqSeq++; abortRec(); busy = false; syncBusy();
    if (!wasBusy || !host().request) { setStatus('已中断', false); return; }
    setStatus('正在中断…', false);
    try { const r = await host().request('cancel', {}); setStatus(r?.message || '已中断', false); }
    catch { setStatus('未确认中断，请检查任务。', false); }
  }
  async function startRec(e) {
    if (busy || wantRec) return;
    e.preventDefault();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setStatus('当前浏览器不支持录音', false); return; }
    bVoice.setPointerCapture?.(e.pointerId);
    wantRec = true; recAbort = false; recChunks = [];
    freezeAnchor(true); recAnchor = draft.anchor; host().quiet?.();
    bVoice.classList.add('nl-rec'); bVoice.textContent = '松开结束'; setStatus('录音中…', true);
    try {
      const owner=cur.id;
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!wantRec || recAbort) { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s; rec = new MediaRecorder(s);
      rec.ondataavailable = (ev) => { if (ev.data?.size) recChunks.push(ev.data); };
      rec.onstop = () => {
        stopTracks(); bVoice.classList.remove('nl-rec'); bVoice.textContent = '按住说话';
        const blob = !recAbort && recChunks.length ? new Blob(recChunks, { type: rec?.mimeType || 'audio/webm' }) : null;
        rec = null; recChunks = [];
        if (!blob || !cur) { if (!busy) setStatus('', false); return; }
        const fr = new FileReader();
        fr.onload = () => cur?.id===owner && decodeVoice(String(fr.result));
        fr.readAsDataURL(blob);
      };
      rec.start();
    } catch { abortRec(); setStatus('无法访问麦克风', false); }
  }
  function stopRec() {
    if (!wantRec) return;
    wantRec = false;
    if (rec && rec.state !== 'inactive') rec.stop();
    else { stopTracks(); bVoice.classList.remove('nl-rec'); bVoice.textContent = '按住说话'; if (!busy) setStatus('', false); }
  }
  tab.addEventListener('click', () => { collapsed = false; syncOpen(); });
  popSearch.addEventListener('input', renderPicker);
  bVoice.addEventListener('pointerdown', startRec);
  bVoice.addEventListener('pointerup', stopRec);
  bVoice.addEventListener('pointercancel', stopRec);
  ta.addEventListener('input', () => {
    draft.text = ta.value;
    if (ta.value.trim() && !draft.anchor) freezeAnchor(false);
    const pos = ta.selectionStart || 0;
    if (pos > 0 && ta.value[pos - 1] === '@') { popSearch.value = ''; setPicker(true, true); }
  });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pickerOpen) setPicker(false);
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); sendChat(); }
  });
  document.addEventListener('click', (e) => { if (pickerOpen && !foot.contains(e.target)) setPicker(false); });
  window.dirRecording=()=>wantRec;
  window.dirUI = function (project) {
    if (!project) {
      if (cur?.id != null) drafts.set(cur.id, draft);
      reqSeq++; busy = false; abortRec(); cur = null; setPicker(false); setStatus('', false); syncOpen(); return;
    }
    const switched = !cur || cur.id !== project.id;
    if (switched) {
      if (cur?.id != null) drafts.set(cur.id, draft);
      draft = drafts.get(project.id) || newDraft();
      retryVoice.classList.toggle('nl-hide',!draft.recording);
      ta.value = draft.text; lastLen = -1; setPicker(false);
    }
    cur = project;
    const idea = project.mode === '知识';
    [...sugRow.children].forEach((c,i)=>{
      c.textContent=(idea?['拟三段大纲','从反例切入','用一句话开场','重写结尾']:['试剪','作为开头','去掉原声','剪短一秒'])[i];
    });
    modeEl.textContent = project.mode || '';
    modeEl.classList.toggle('nl-hide', !project.mode);
    revTxt.textContent = project.revision ? `版本 ${project.revision}` : '待生成方案';
    renderPlan(); renderDialog(switched); renderChips(); renderAnchor();
    if (pickerOpen) renderPicker();
    syncBusy(); syncOpen();
  };
})();