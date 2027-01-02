(() => {
  'use strict';
  if (window.dirUI) return;
  const CSS = `
body.director-open{--director-width:clamp(360px,29vw,480px);padding-right:var(--director-width)}
#nl-dir,#nl-dir *{box-sizing:border-box}
#nl-dir{position:fixed;top:0;right:0;bottom:0;width:var(--director-width,360px);z-index:9990;display:flex;flex-direction:column;overflow:hidden;background:#f7f4ec;color:#232824;border-left:1px solid #d9d2c3;box-shadow:-4px 0 20px rgba(24,36,28,.08);font:13px/1.45 system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif}
#nl-dir.nl-hide,#nl-tab.nl-hide,.nl-hide{display:none!important}
#nl-tab{position:fixed;right:14px;bottom:18px;z-index:9990;display:flex;align-items:center;gap:6px;padding:8px 14px;border:1px solid #1f4e3d;border-radius:999px;background:#1f4e3d;color:#f7f4ec;font:600 13px/1 system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(20,46,35,.22)}
#nl-tab.nl-tab-warn{background:#8c3b2e;border-color:#8c3b2e}
.nl-hd,.nl-bar,.nl-row,.nl-sug{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.nl-hd{flex:none;justify-content:space-between;padding:9px 11px;background:#efeae0;border-bottom:1px solid #d9d2c3}
.nl-ttl{font-weight:700;color:#1f4e3d;font-size:14px}
.nl-mode{font-size:11px;padding:1px 6px;border-radius:4px;background:#e3ece6;color:#1f4e3d}
.nl-prov{flex:none;display:flex;align-items:center;gap:4px;padding:6px 10px;background:#f4efe4;border-bottom:1px solid #dfd8c9;overflow-x:auto;scrollbar-width:thin}
.nl-pbtn{flex:none;padding:3px 8px;border:1px solid #cfc7b6;border-radius:999px;background:#fffdf8;color:#39423b;font:inherit;font-size:11.5px;cursor:pointer;white-space:nowrap}
.nl-pbtn:hover{border-color:#1f4e3d;color:#1f4e3d}
.nl-pbtn.is-on{background:#1f4e3d;border-color:#1f4e3d;color:#f7f4ec;font-weight:600}
.nl-pbtn.is-on.is-ext{background:#9b4a24;border-color:#9b4a24;color:#fffdf8}
.nl-pbtn.is-unavail{border-style:dashed;color:#8c3b2e;border-color:#cfa29c}
.nl-pbtn.is-on.is-unavail{background:#8c3b2e;border-color:#8c3b2e;color:#fff}
.nl-rrail{flex:none;display:flex;align-items:center;gap:4px;padding:5px 10px;background:#f7f3e8;border-bottom:1px solid #e2dccf;overflow-x:auto;scrollbar-width:thin;font-size:11.5px}
.nl-rrail-lbl{color:#666f67;flex:none;margin-right:2px}
.nl-rbtn{flex:none;padding:2px 7px;border:1px solid #d5cebe;border-radius:5px;background:#fffdf8;color:#3d473f;font:inherit;font-size:11px;cursor:pointer;font-variant-numeric:tabular-nums}
.nl-rbtn.is-pub-rbtn{border-color:#d8a98a;color:#8d4520;background:#fdf7f2}
.nl-rbtn:hover{border-color:#1f4e3d;color:#1f4e3d}
.nl-rbtn.is-on{background:#1f4e3d;border-color:#1f4e3d;color:#f7f4ec;font-weight:600}
.nl-rbtn.is-replay-on{background:#7a5628;border-color:#7a5628;color:#fffdf8;font-weight:600}
.nl-rfilter{margin-left:auto;flex:none;padding:1px 6px;border:1px solid #d5cebe;border-radius:999px;background:#fffdf8;color:#5b665d;font:inherit;font-size:10.5px;cursor:pointer}
.nl-rfilter.is-on{background:#f7e7dc;border-color:#c96a38;color:#8d4520;font-weight:600}
.nl-replay-bar{flex:none;display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;padding:7px 11px;background:#fbf4e4;border-bottom:1px solid #d8c293;border-left:3px solid #9a7b3f;font-size:12px;color:#6e5220}
.nl-replay-card{padding:10px 11px;display:flex;flex-direction:column;gap:8px;font-size:12.5px}
.nl-replay-card > .nl-tm{white-space:normal;overflow-wrap:anywhere}
.nl-rcard-sec{padding:7px 9px;background:#fffdf8;border:1px solid #e0d9ca;border-radius:7px;display:flex;flex-direction:column;gap:4px}
.nl-rcard-sec.is-readonly{background:#f7f4ec;border-style:dashed}
.nl-rcard-k{font-size:11px;color:#667067;font-weight:600}
.nl-turn-meta{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:4px;font-size:10.5px;color:#667067}
.nl-obs-wrap{margin-top:6px;padding-top:6px;border-top:1px dashed #dfd8c9;display:flex;flex-direction:column;gap:4px}
.nl-obs-note{font-size:10.5px;color:#667067}
.nl-obs-btn{display:flex;flex-direction:column;gap:2px;width:100%;text-align:left;padding:6px 8px;border:1px solid #d4cbb9;border-radius:6px;background:#faf7f0;color:#232824;font:inherit;font-size:11.5px;cursor:pointer}
.nl-obs-btn:hover:not(:disabled){border-color:#1f4e3d;background:#edf3ef}
.nl-obs-btn.is-invalid,.nl-obs-btn:disabled{opacity:.65;cursor:not-allowed;background:#f5f2eb;border-style:dashed;border-color:#d4b7b3;color:#6e5b59}
.nl-obs-row{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;width:100%}
.nl-obs-ro{padding:5px 7px;border:1px dashed #d7cfc0;border-radius:6px;background:#f8f5ee;font-size:11.5px;display:flex;flex-direction:column;gap:2px}
.nl-tag{font-size:10px;padding:1px 5px;border-radius:4px;background:#e8efe9;color:#1f4e3d}
.nl-tag.is-pub{background:#f7e7dc;color:#8d4520}
.nl-tag.is-priv{background:#efeae0;color:#666f67;border:1px dashed #c4bba8}
.nl-tag.is-state{background:#edf4ef;color:#24523f}
.nl-tag.is-warn{background:#fbeae8;color:#8c3b2e}
.nl-pub-foot{flex:none;padding:9px 10px 11px;background:#f6efe6;border-top:2px solid #c96a38;display:flex;flex-direction:column;gap:7px;max-height:60%;overflow-y:auto}
.nl-pub-iso{padding:6px 8px;border-radius:6px;background:#fcf5ed;border:1px solid #e2bfa6;color:#7d3c1b;font-size:11.5px;line-height:1.45}
.nl-pub-hist{padding:6px 8px;border-radius:6px;background:#fffaf4;border:1px solid #e3ccb8;display:flex;flex-direction:column;gap:5px;font-size:11.5px;color:#4e3a2b}
.nl-pub-hhead{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.nl-pub-hlist{max-height:112px;overflow:auto;display:flex;flex-direction:column;gap:4px;padding-top:3px;border-top:1px dashed #e3ccb8}
.nl-pub-hitem{display:flex;align-items:flex-start;gap:6px;padding:4px 6px;border-radius:5px;background:#fcf7f0;border:1px solid #ead8c8;font-size:11px;line-height:1.35;cursor:pointer}
.nl-pub-hitem input{margin-top:2px;flex:none}
.nl-pub-htxt{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.nl-pub-htxt span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nl-pub-htxt small{color:#7a6554;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nl-pub-unavail{padding:8px 9px;border-radius:6px;background:#fdf3f2;border:1px dashed #c9867f;color:#8c3b2e;font-size:12px;display:flex;flex-direction:column;gap:6px}
.nl-pub-ta{width:100%;min-height:64px;max-height:120px;resize:vertical;padding:7px 9px;border:1px solid #d4b8a1;border-radius:7px;background:#fffdf9;color:#232824;font:inherit;outline:none}
.nl-pub-ta:focus{border-color:#9b4a24}
.nl-pub-chk{display:flex;align-items:flex-start;gap:6px;font-size:11.5px;color:#4e3a2b;cursor:pointer;line-height:1.4}
.nl-pub-chk input{margin-top:2px;flex:none}
.nl-pub-err{padding:6px 8px;border-radius:6px;background:#fdf3f2;border:1px solid #ddb0ab;color:#8c3b2e;font-size:11.5px;display:flex;flex-direction:column;gap:5px}
.nl-priv-hint{font-size:11px;color:#666f67;padding:3px 6px;border-left:2px dashed #bdb4a0;background:#f5f1e6;border-radius:0 4px 4px 0}
#nl-dir.is-replay .nl-foot,#nl-dir.is-replay .nl-pub-foot,#nl-dir.is-replay .nl-pending,#nl-dir.is-replay .nl-rev,#nl-dir.is-replay .nl-plan,#nl-dir.is-replay .nl-stale{display:none!important}
.nl-btn{padding:4px 8px;border:1px solid #cfc7b6;border-radius:6px;background:#fffdf8;color:#232824;font:inherit;font-size:12px;cursor:pointer;user-select:none;touch-action:none}
.nl-btn:hover:not(:disabled){border-color:#1f4e3d;color:#1f4e3d}
.nl-btn:disabled{opacity:.45;cursor:not-allowed}
.nl-pri{background:#1f4e3d;border-color:#1f4e3d;color:#f7f4ec}
.nl-pri:hover:not(:disabled){background:#173c2f;color:#fff}
.nl-dan{border-color:#b8423b;color:#a6322d;background:#fdf3f2}
.nl-warn{border-color:#9a7b3f;color:#7a5628;background:#fbf4e4}
.nl-rec{background:#a6322d;border-color:#a6322d;color:#fff}
.nl-tall-btn{display:none}
.nl-st{flex:none;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 11px;background:#f2ede2;border-bottom:1px solid #dfd8c9;font-size:12px;color:#555d56}
.nl-body{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;display:flex;flex-direction:column}
.nl-task{padding:8px 11px;border-bottom:1px solid #d9d2c3;background:#f4efe3;display:flex;flex-direction:column;gap:6px;font-size:12px}
.nl-task.is-running{background:#eaf2ee;border-left:3px solid #1f4e3d}
.nl-task.is-waiting{background:#fbf5e6;border-left:3px solid #9a7b3f}
.nl-task.is-interrupted{background:#fbf4e4;border-left:3px solid #9a7b3f}
.nl-task.is-failed{background:#fdf3f2;border-left:3px solid #a6322d}
.nl-task.is-done{background:#edf4ef;border-left:3px solid #2c5543}
.nl-task-hd{display:flex;align-items:center;justify-content:space-between;gap:6px;font-weight:600}
.nl-task-ttl{display:inline-flex;align-items:center;gap:6px;min-width:0}
.nl-tdot{width:7px;height:7px;border-radius:50%;flex:none;background:#1f4e3d;animation:nlPulse 1.5s ease-in-out infinite}
.nl-task.is-waiting .nl-tdot{background:#9a7b3f}
@keyframes nlPulse{0%,100%{opacity:1}50%{opacity:.3}}
@media (prefers-reduced-motion:reduce){.nl-tdot{animation:none}}
.nl-task-msg{color:#444d46;word-break:break-word}
.nl-task-sub{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:11px;color:#626b63}
.nl-links{border-bottom:1px solid #d9d2c3;background:#fbf9f3}
.nl-links summary{padding:6px 11px;cursor:pointer;font-weight:600;color:#1f4e3d;font-size:12px;user-select:none;display:flex;align-items:center;justify-content:space-between;gap:6px}
.nl-links summary.has-off{color:#a6322d}
.nl-lbody{max-height:148px;overflow:auto;padding:0 10px 8px;display:flex;flex-direction:column;gap:5px}
.nl-lmeta{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11px;color:#5b665d}
.nl-lrow{display:flex;align-items:center;gap:5px;padding:5px 7px;border:1px solid #e2dccf;border-radius:6px;background:#fffdf8;font-size:12px}
.nl-lrow.is-off{border-color:#d8a39e;background:#fdf5f4}
.nl-ltag{font-size:10px;padding:1px 4px;border-radius:3px;background:#e6efe9;color:#1f4e3d;flex:none}
.nl-lstate{font-size:10px;padding:1px 5px;border-radius:999px;background:#e6efe9;color:#1f4e3d;flex:none}
.nl-lstate.is-off{background:#f7e2e0;color:#a6322d}
.nl-plan{border-bottom:1px solid #d9d2c3;background:#fbf9f3}
.nl-plan summary{padding:6px 11px;cursor:pointer;font-weight:600;color:#1f4e3d;font-size:12px;user-select:none}
.nl-plist{max-height:120px;overflow:auto;padding:0 10px 7px;display:flex;flex-direction:column;gap:4px}
.nl-cited{display:flex;gap:4px;align-items:stretch;flex:none}
.nl-cited .nl-pitem{min-width:0;flex:1;overflow-wrap:anywhere}
.nl-source{border:1px solid #d9d2c3;background:#f4f0e7;color:#1f4e3d;font:inherit;font-size:12px;cursor:pointer;padding:4px;min-width:46px}
.nl-source:hover{background:#edf3ef;border-color:#1f4e3d}
.nl-pitem{display:flex;align-items:center;justify-content:space-between;gap:6px;width:100%;text-align:left;padding:5px 8px;border:1px solid #e2dccf;border-radius:6px;background:#fffdf8;color:#232824;font:inherit;font-size:12px;cursor:pointer}
.nl-pitem:hover{border-color:#1f4e3d;background:#edf3ef}
.nl-pitem.is-stale{border-color:#c96e66;background:#fdf3f2;color:#73241c}
.nl-pitem.is-stale:hover{border-color:#a6322d;background:#fbe7e5}
.nl-stale{padding:8px 11px;background:#fdf3f2;border-bottom:1px solid #dfb4af;border-left:3px solid #a6322d;display:flex;flex-direction:column;gap:5px;font-size:12px;color:#6e241c}
.nl-stale-hd{display:flex;align-items:center;justify-content:space-between;gap:6px;font-weight:700;color:#8c2a20}
.nl-stale-list{margin:0;padding-left:16px;display:flex;flex-direction:column;gap:2px;color:#54211c}
.nl-stale-tip{font-size:11.5px;color:#7b3d35}
.nl-pending{padding:8px 11px;background:#fbf5e6;border-bottom:1px solid #d9c89f;border-left:3px solid #9a7b3f;display:flex;flex-direction:column;gap:6px;font-size:12px}
.nl-pending-hd{display:flex;align-items:center;justify-content:space-between;gap:6px;font-weight:700;color:#6e5220}
.nl-pending-list{margin:0;padding-left:16px;max-height:92px;overflow:auto;color:#3c3422;display:flex;flex-direction:column;gap:2px}
.nl-pending-plan summary{cursor:pointer;color:#6e5220;font-size:11.5px;user-select:none}
.nl-rev{justify-content:space-between;padding:6px 11px;background:#f5f1e6;border-bottom:1px solid #d9d2c3;font-size:12px;color:#59615a}
.nl-tm{font-variant-numeric:tabular-nums;color:#626b63;font-size:11px;white-space:nowrap}
.nl-mute{font-size:10px;padding:0 4px;border-radius:3px;background:#efe6d8;color:#7a5628}
.nl-mute.is-import{background:#e3f0ea;color:#1f5d45}
.nl-log{flex:1 0 auto;min-height:72px;padding:10px 11px;display:flex;flex-direction:column;gap:8px}
.nl-msg{padding:8px 10px;border-radius:8px;white-space:pre-wrap;word-break:break-word;max-width:94%}
.nl-u{align-self:flex-end;background:#1f4e3d;color:#f7f4ec}
.nl-a{align-self:flex-start;background:#fffdf8;border:1px solid #dfd8c9;color:#232824}
.nl-empty{margin:18px 4px;color:#4b574e;font-size:14px;line-height:1.65}
.nl-empty strong{display:block;color:#193d31;font:600 21px/1.45 var(--serif,serif);margin:6px 0 12px}
.nl-empty p{margin:0 0 12px}
.nl-example{padding:8px 12px;border-left:2px solid #b78743;background:#f1ece0;color:#464938}
.nl-empty small{font-size:12px}
#nl-dir .nl-foot .nl-btn{min-height:36px}
#nl-dir .nl-chip-s{min-height:30px;font-size:12px}
#nl-dir .nl-ta{font-size:14px;line-height:1.5}
.nl-foot{flex:none;position:relative;padding:8px 10px 10px;background:#efeae0;border-top:1px solid #d9d2c3;display:flex;flex-direction:column;gap:6px;max-height:54%;overflow-y:auto}
.nl-vdraft{padding:7px 8px;background:#f7f4ec;border:1px dashed #bfa980;border-radius:7px;display:flex;flex-direction:column;gap:5px;font-size:12px}
.nl-vdraft-hd{display:flex;align-items:center;justify-content:space-between;gap:6px;font-weight:600;color:#6e5220}
.nl-vdraft audio{width:100%;height:30px}
.nl-vdraft-txt{padding:5px 7px;background:#f7f4ec;border-radius:5px;white-space:pre-wrap;word-break:break-word;color:#232824}
.nl-disambig{padding:7px 8px;background:#fbf4e4;border:1px solid #d6bf8d;border-radius:7px;display:flex;flex-direction:column;gap:5px;font-size:12px}
.nl-disambig-ttl{font-weight:600;color:#6e5220}
.nl-chip-s{padding:2px 7px;border:1px solid #d3cbb9;border-radius:999px;background:#fbf9f3;color:#475249;font-size:11px;cursor:pointer;flex:none}
.nl-chip-s:hover{border-color:#1f4e3d;color:#1f4e3d}
.nl-picks{display:flex;flex-wrap:wrap;gap:4px}
.nl-pill{display:inline-flex;align-items:center;gap:3px;padding:2px 6px;border:1px solid #1f4e3d;border-radius:6px;background:#e6f0ea;color:#193e30;font-size:11px}
.nl-pill input{width:44px;padding:1px 3px;border:1px solid #bfd0c6;border-radius:4px;background:#fffdf8;color:#232824;font-size:11px;font-variant-numeric:tabular-nums}
.nl-x{border:none;background:none;color:inherit;cursor:pointer;padding:0 2px;font-weight:700}
.nl-pop{position:absolute;left:10px;right:10px;bottom:100%;margin-bottom:6px;max-height:220px;display:flex;flex-direction:column;background:#fffdf8;border:1px solid #c9c0ae;border-radius:8px;box-shadow:0 -6px 20px rgba(24,36,28,.14);overflow:hidden;z-index:20}
.nl-pop input[type=search]{width:100%;padding:7px 9px;border:none;border-bottom:1px solid #e3ddd0;background:#fbf9f3;font:inherit;outline:none}
.nl-rlist{overflow:auto;padding:4px}
.nl-ritem{display:flex;align-items:center;gap:6px;padding:5px 6px;border-radius:6px;cursor:pointer;font-size:12px}
.nl-ritem:hover{background:#edf3ef}
.nl-ritem img{width:34px;height:22px;object-fit:cover;border-radius:3px;background:#e5dfd2;flex-shrink:0}
.nl-ta{width:100%;min-height:54px;max-height:110px;resize:vertical;padding:7px 9px;border:1px solid #cfc7b6;border-radius:7px;background:#fffdf8;color:#232824;font:inherit;outline:none}
.nl-ta:focus{border-color:#1f4e3d}
.nl-anc{font-size:11px;color:#5b665d;display:flex;align-items:center;gap:4px}
.nl-grow{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#nl-dir{background:var(--paper,#f7f4ec);box-shadow:none}
#nl-dir .nl-hd{padding:14px 16px;background:transparent}
#nl-dir .nl-ttl{font:600 19px var(--serif,serif)}
#nl-dir .nl-msg{font-size:14px;line-height:1.7;padding:10px 13px;overflow-wrap:anywhere}
#nl-dir .nl-log{gap:14px;padding:16px}
#nl-dir .nl-foot{background:var(--paper-2,#fffdf8);padding:12px 14px}
#nl-dir .nl-prov,#nl-dir .nl-rrail{background:transparent;padding:7px 14px}
#nl-dir .nl-sug{margin-top:7px}
#nl-dir .nl-tools summary,#nl-dir .nl-voice-ref summary{cursor:pointer;font-size:13px;color:#285341}
#nl-dir .nl-voice-ref{padding:9px 12px;border-bottom:1px solid #ddd7ca}
#nl-dir .nl-voice-ref p{overflow-wrap:anywhere;line-height:1.6;margin:8px 0}
#nl-dir .nl-voice-ref{flex:none}
#nl-dir .nl-voice-ref > summary{font-weight:650}
#nl-dir .nl-voice-ref[open]{background:#fffdf8}
#nl-dir .nl-voice-ref .nl-checkpoint{font-weight:650;color:#27533e;margin:12px 0 4px}
#nl-dir .nl-block-reason{background:#faecd9;color:#713b12;padding:8px 10px;border-left:3px solid #b96c23}
#nl-dir .nl-voice-ref [hidden]{display:none!important}
#nl-dir .nl-voice-ref .nl-trials{padding:0;border:0}
#nl-dir .nl-voice-ref .nl-direct-lines{border-top:1px solid #ddd7ca;margin-top:8px;padding-top:8px}
#nl-dir .nl-voice-ref button{margin:2px 5px 5px 0}
#nl-dir .nl-reading-plan{margin:8px 0;padding:10px;background:#e9eee7;color:#223c32;border-left:3px solid #52715f}
#nl-dir .nl-reading-plan input,#nl-dir .nl-reading-plan select{padding:6px;min-width:0;border:1px solid #a7b6aa;border-radius:4px;color:inherit;background:#fffdf8;font:inherit}
#nl-dir .nl-reading-plan input[type=number]{width:60px}
#nl-dir .nl-reading-plan input[type=text]{width:100%;box-sizing:border-box;margin-bottom:6px}
#nl-dir .nl-reading-plan .nl-row{margin-top:10px}
#nl-dir .nl-cue-index{max-height:10em;overflow:auto;margin-top:8px}
#nl-dir .nl-cue-index .nl-btn{display:block;width:100%;white-space:normal;text-align:left;overflow-wrap:anywhere;border:none;border-radius:0;border-top:1px solid #ccd6ce;background:transparent;color:inherit}
#nl-dir .nl-cue-index .nl-btn:is(:hover,[aria-current=true]){background:#fffdf8}
#nl-dir .nl-reading-plan .nl-row{flex-wrap:wrap}
#nl-dir .nl-reading-plan .nl-overwrite{display:block;color:#803711;margin:4px 0 8px}
#nl-dir .nl-reading-plan .nl-overwrite[hidden]{display:none}
#nl-dir .nl-trials{padding-bottom:8px;border-bottom:1px solid var(--line,#ddd7ca)}
#nl-dir .nl-direct-lines{margin-top:8px}
#nl-dir .nl-direct-lines summary{list-style:revert}
#nl-dir .nl-ta{min-height:74px;border-radius:9px;padding:10px}
#nl-dir :focus-visible{outline:2px solid #bd601d;outline-offset:1px}
@media (max-width:900px){
  body.director-open{padding-right:0}
  #nl-dir{top:auto;left:0;right:0;bottom:0;width:100%;height:min(44vh,374px);max-height:44vh;border-left:none;border-top:1px solid #cfc7b6;border-radius:14px 14px 0 0;box-shadow:0 -6px 24px rgba(24,36,28,.16)}
  #nl-dir.nl-tall{height:78vh;max-height:78vh}
  #nl-dir.has-pending .nl-foot,#nl-dir.has-pending .nl-pub-foot{display:none}
  #nl-dir .nl-hd{padding:7px 10px}
  #nl-dir .nl-prov,#nl-dir .nl-rrail{padding:4px 8px}
  #nl-dir .nl-foot,#nl-dir .nl-pub-foot{padding:6px 10px 8px;gap:5px;max-height:68%;overflow-y:auto;-webkit-overflow-scrolling:touch}
  #nl-dir .nl-ta{min-height:40px;max-height:76px;padding:6px 8px}
  #nl-dir .nl-log{min-height:48px;padding:8px 10px}
  #nl-dir .nl-pending-list{max-height:none;overflow:visible}
  #nl-dir .nl-plist,#nl-dir .nl-lbody{max-height:none;overflow:visible}
  .nl-tall-btn{display:inline-block}
  .nl-sug{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:thin;padding-bottom:2px}
  .nl-pop{position:fixed;left:10px;right:10px;bottom:10px;top:auto;max-height:55vh;z-index:10010}
  #nl-tab{left:12px;right:12px;bottom:10px;justify-content:center}
}`;
  const el = (t, c, txt) => { const n = document.createElement(t); if (c) n.className = c; if (txt != null) n.textContent = String(txt); return n; };
  const fmt = (s) => { if (s == null || !Number.isFinite(+s)) return '--:--'; const v = Math.max(0, +s); return `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`; };
  const host = () => window.dirHost || {};
  const safePoster = (p) => (typeof p === 'string' && /^album\/[a-f0-9]+\/[a-f0-9-]+\.jpg$/.test(p) ? p.trim() : '');
  const safeAudio = (u) => (typeof u === 'string' && /^data:audio\/[\w.+-]+;base64,[A-Za-z0-9+/=]+$/.test(u) ? u : '');
  const newDraft = () => ({ text: '', picked: new Map(), anchor: null, recording: null, voiceDraft: null, disambig: null });
  const DEICTIC_RE = /(这(一)?(段|镜|里|个|处)|那(一)?(段|镜|里|个|处)|刚才|前面|这里|当前|此段|本镜)/;
  const PUBLIC_BLOCK_RE = /sk-|:\/\/|[a-z]:[\\/]|[/\\]|data:|@|[\x00-\x08]/i;
  const PROVIDERS = [
    { id: 'local', label: '本机导演', ext: false },
    { id: 'minimax', label: 'MiniMax', ext: true },
    { id: 'deepseek', label: 'DeepSeek', ext: true },
    { id: 'codex', label: 'Codex', ext: true }
  ];
  const makeReqId = () => {
    try {
      if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    } catch {}
    return 'req_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 12);
  };
  const METRIC_LABELS = { presence: '连续命中帧数', ocr: '本机文字置信度', motion: '画面变化', brightness_change: '亮度变化' };
  const metricLabel = (metric, value) => {
    const name = METRIC_LABELS[metric] || '画面变化信号';
    if (value !== undefined && value !== null && value !== '' && Number.isFinite(+value)) {
      return `${name} ${metric === 'presence' ? +value : (+value).toFixed(2)}`;
    }
    return name;
  };
  const isCodexReady = () => Boolean(cur?.codexAvailable === true || cur?.providers?.codex?.available === true);
  const engineSummary = (d) => {
    const e = d?.engine;
    if (e === 'local-observation') return '本机画面采样';
    if (e?.grounding?.fallback) return '本机提示 · 模型回答依据不足';
    if (e && typeof e === 'object') {
      const prov = e.provider === 'minimax' ? 'MiniMax' : e.provider === 'deepseek' ? 'DeepSeek' : e.provider === 'codex' ? 'Codex' : (e.provider || '');
      const model = e.model ? String(e.model) : '';
      if (prov && model) return `${prov} · ${model}`;
      return model || prov || '本机模型';
    }
    if (e === 'local-command') return '本机指令';
    if (typeof e === 'string' && e) return e;
    return '本机模型';
  };
  const isPublicTurn = (d) => Boolean(d?.engine && typeof d.engine === 'object' && ['minimax', 'deepseek', 'codex'].includes(d.engine.provider));

  const style = el('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const drafts = new Map();
  let cur = null, collapsed = false, tall = false, userCollapsed = false, userOpenedNarrow = false;
  let busy = false, cancelling = false, pickerOpen = false, reqSeq = 0, lastLen = -1;
  let draft = newDraft(), rec = null, stream = null, wantRec = false, recAbort = false, recChunks = [], tapRecMode = false;
  let taskPollTimer = null, elapsedTimer = null, runStartedAt = 0, runLabel = '', dismissedDoneMsg = '', prevTaskState = 'idle';
  let taskPhaseTimer = null, taskPhaseStartedAt = 0, taskPhaseKey = '', taskPhaseTimerEl = null;
  let activeProvider = 'local', replayIdx = null, replayFilter = 'all', publicReqId = '', publicErrMsg = '';
  let publicHistEnabled = false;
  const publicHistSelected = new Set();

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
  const bLink = mkBtn('外链', '', () => {
    const links = Array.isArray(cur?.links) ? cur.links : [];
    if (links.length) {
      linksBox.open = !linksBox.open;
    } else {
      run('link', {});
    }
  });
  const bUndo = mkBtn('撤销', '', () => run('undo', {}));
  const bRedo = mkBtn('恢复', '', () => run('redo', {}));
  const bTall = mkBtn('加高', 'nl-tall-btn', () => { tall = !tall; syncOpen(); });
  const bFold = mkBtn('收起', '', () => { collapsed = true; userCollapsed = true; userOpenedNarrow = false; syncOpen(); });
  hdR.append(bLink, bUndo, bRedo, bTall, bFold);
  hd.append(hdL, hdR);

  const stBar = el('div', 'nl-st nl-hide');
  const stTxt = el('span', 'nl-grow');
  const bCancel = mkBtn('中断', 'nl-dan', handleCancel);
  stBar.append(stTxt, bCancel);

  const provBar = el('div', 'nl-prov');
  provBar.setAttribute('role', 'radiogroup');
  provBar.setAttribute('aria-label', '导演选择');
  const provBtns = new Map();
  PROVIDERS.forEach((p) => {
    const b = el('button', `nl-pbtn${p.ext ? ' is-ext' : ''}`, p.label);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.dataset.provider = p.id;
    b.addEventListener('click', () => switchProvider(p.id));
    provBtns.set(p.id, b);
    provBar.appendChild(b);
  });

  const replayRail = el('div', 'nl-rrail nl-hide');
  const replayBanner = el('div', 'nl-replay-bar nl-hide');
  const replayCard = el('div', 'nl-replay-card nl-hide');

  const taskBar = el('div', 'nl-task nl-hide');
  const staleBox = el('div', 'nl-stale nl-hide');
  staleBox.setAttribute('role', 'alert');

  const linksBox = el('details', 'nl-links nl-hide');
  const linksSum = el('summary');
  const linksBody = el('div', 'nl-lbody');
  linksBox.append(linksSum, linksBody);

  const planBox = el('details', 'nl-plan');
  planBox.open = false;
  const planSum = el('summary', '', '分镜顺序预览');
  const planList = el('div', 'nl-plist');
  planBox.append(planSum, planList);

  const refsPanel = el('details', 'nl-voice-ref');
  const refInfo = el('p', '', '选择本机录音交接单，核对可参考的情绪。');
  refInfo.setAttribute('role', 'status');
  refsPanel.append(el('summary', '', '配音参考'), refInfo, mkBtn('定位 Draqiva 录音台', '', () => {
    if (busy || cancelling) return;
    run('recorder', {}, res => { refInfo.textContent = res.message; },
        () => { refInfo.textContent = '无法定位。可以直接选择已有交接单。'; });
  }), mkBtn('核验本机录音交接单', '', () => {
    if (busy || cancelling) return;
    const checkedKey=voicePlan.dataset.key;
    referenceMoods=null;
    refInfo.textContent = '请选择录音台中当前声音身份的交接单。';
    run('emotion', {}, res => {
      if(checkedKey!==voicePlan.dataset.key)return;
      refInfo.textContent=res?.message||'已取消';
      if(Array.isArray(res?.available))referenceMoods={names:new Set(res.available),live:res.live===true};
      syncBusy();
    },
        () => { refInfo.textContent = '未核验，请重新选择有效交接单。'; });
  }));

  const trialPanel = el('div', 'nl-trials');
  const trialHint = el('p');
  const blocked = el('p','nl-block-reason');
  blocked.setAttribute('role','status');
  const refreshTrial = mkBtn('检查试配进度','',async () => {
    if (busy || cancelling || isReplaying()) return;
    const id=cur?.id;
    refreshTrial.disabled=true;
    try {
      const ok=await host().refresh();
      if (cur?.id===id) setStatus(!ok?'刷新失败，已保留当前安排。':cur.trialPresent?'已收到批次，预览时核验。':'未发现新批次，已保留当前安排。', false);
    } finally {syncBusy();}
  });
  const previewTrial = mkBtn('预览本次试配', '', () => {
    if (previewTrial.disabled || isReplaying()) return;
    run('chat', { text: '预览本次试配', provider: 'local', baseRevision: cur.revision,
      refs: [], anchor: null, preview: true, requestId: makeReqId() });
  });
  const voicePlan=el('details','nl-reading-plan');
  const voiceTitle=el('summary','','安排情绪与读法');
  const cueFrom=el('input'),cueTo=el('input');
  for(const [box,name] of [[cueFrom,'起始镜号'],[cueTo,'结束镜号']]){
    box.type='number';box.min='1';box.step='1';box.value='1';
    box.setAttribute('aria-label',name);
  }
  const moods={neutral:'平静', warm:'温暖', curious:'好奇', bright:'轻快', serious:'郑重', reflective:'沉思'};
  const cueMood=el('select');
  cueMood.setAttribute('aria-label','配音参考情绪');
  for(const [id,name] of Object.entries(moods))cueMood.append(new Option(name,id));
  const cueNote=el('input');
  cueNote.type='text';cueNote.maxLength=100;
  cueNote.placeholder='读法选填，如「问完停一下，尾音放轻」';
  cueNote.setAttribute('aria-label','配音读法');
  const cueSample=el('p'),cueList=el('div','nl-cue-index');
  const coverage=el('p'),chapterPicker=el('select'),nav=el('div','nl-row');
  coverage.setAttribute('role','status');
  chapterPicker.setAttribute('aria-label','选择整章配音范围');
  let referenceMoods=null,lastChoice,lastIndex;
  const gap=mkBtn('下一个未安排','',()=>{
    if(gap.disabled)return;
    const total=cur.plan.length;
    const start=Number.isInteger(cueFrom.valueAsNumber)?cueFrom.valueAsNumber:0;
    for(let j=0;j<total;j++){
      const n=((Math.max(0,start)+j)%total)+1;
      if(!cur.voiceDirections?.[n])return window.dirReadLine(cur.id,cur.revision,n);
    }
  });
  nav.append(chapterPicker,gap);
  const overwrite=el('label','nl-overwrite'),permit=el('input'),warning=el('span');
  permit.type='checkbox';
  permit.onchange=()=>syncBusy();
  overwrite.append(permit,warning);
  function selectRange(first,last){
    cueFrom.value=String(first);
    cueTo.value=String(last);
    recall();
    syncBusy();
    cueMood.focus();
  }
  chapterPicker.onchange=()=>{
    if(chapterPicker.value)selectRange(...chapterPicker.value.split('-').map(Number));
  };
  const saveCue=mkBtn('记下安排','',()=>{
    if(saveCue.disabled||isReplaying())return;
    const a=cueFrom.valueAsNumber,b=cueTo.valueAsNumber;
    const span=a===b?String(a):a+'至'+b;
    const note=cueNote.value.trim();
    cueChat('第'+span+'镜配音用'+moods[cueMood.value]+(note?'，读法：'+note:''));
  });
  const resetCues=el('details'),clearAll=el('input'),clearLabel=el('label');
  clearAll.type='checkbox';
  clearAll.onchange=()=>syncBusy();
  clearLabel.append(clearAll,' 撤回本版所有读法，保留已采用的声音');
  const clearRange=mkBtn('撤回所选读法','',()=>{
    if(clearRange.disabled||isReplaying())return;
    const a=cueFrom.valueAsNumber,b=cueTo.valueAsNumber;
    cueChat('撤回第'+(a===b?a:a+'至'+b)+'镜配音安排');
  });
  resetCues.append(el('summary','','撤回安排'),clearRange,clearLabel);
  const clearCue=mkBtn('撤回本版安排','',()=>{
    if(!clearCue.disabled&&!isReplaying())cueChat('撤回本版配音安排');
  });
  resetCues.append(clearCue);
  function cueChat(text){
    const key=cueKey();
    run('chat',{text,provider:'local',baseRevision:cur.revision,refs:[],anchor:null,preview:true,requestId:makeReqId()},
        ()=>{if(!text.startsWith('撤回'))readings.delete(key);recall()});
  }
  const cueRange=el('div','nl-row');
  cueRange.append('第',cueFrom,'至',cueTo,'镜',cueMood);
  voicePlan.append(voiceTitle,nav,cueRange,cueSample,cueNote,overwrite,saveCue,cueList,resetCues);
  trialPanel.append(voicePlan);
  const readings=new Map();
  const cueKey=()=>cueFrom.valueAsNumber+'-'+cueTo.valueAsNumber;
  const remember=()=>{readings.set(cueKey(),[cueMood.value,cueNote.value]);syncBusy()};
  cueMood.onchange=remember;
  cueNote.oninput=remember;
  function recall(){
    const first=cur.voiceDirections?.[cueFrom.valueAsNumber];
    const saved=readings.get(cueKey());
    cueMood.value=saved?.[0]??first?.emotion??'neutral';
    cueNote.value=saved?.[1]??first?.instruction??'';
  }
  window.dirReadLine=(id,revision,n)=>{
    if(busy||cur?.id!==id||cur.revision!==revision||refsPanel.hidden||
       !Number.isInteger(n)||!cur.plan?.[n-1])return;
    if(collapsed)tab.click();
    refsPanel.open=voicePlan.open=true;
    cueFrom.value=cueTo.value=String(n);
    recall();
    syncBusy();
    (cueMood.disabled?voiceTitle:cueMood).focus({preventScroll:true});
    voicePlan.scrollIntoView({block:'nearest'});
  };
  cueFrom.oninput=()=>{cueTo.value=cueFrom.value;recall();syncBusy()};
  cueTo.oninput=()=>{recall();syncBusy()};
  function syncDirection(rows,locked){
    const key=JSON.stringify([cur?.id,cur?.revision]);
    if(key!==voicePlan.dataset.key){
      readings.clear();
      referenceMoods=null;
      permit.checked=false;
      if(voicePlan.dataset.key)refInfo.textContent='选择本机交接单核验当前版本的参考权限。';
      voicePlan.dataset.key=key;
      cueFrom.value=cueTo.value='1';cueNote.value='';cueMood.value='neutral';
      voicePlan.open=false;
    }
    cueFrom.max=cueTo.max=String(rows.length);
    const first=cueFrom.valueAsNumber,last=cueTo.valueAsNumber;
    const valid=Number.isInteger(first)&&Number.isInteger(last)&&first>0&&first<=last&&last<=rows.length;
    const excerpt=valid?rows[first-1].label+(last>first?' … '+rows[last-1].label:''):'请选择连续镜头';
    if(cueSample.textContent!==excerpt)cueSample.textContent=excerpt;
    const directions=cur?.voiceDirections||{};
    const cues=Object.entries(directions);
    const title='1　安排情绪与读法'+(cues.length?' · '+cues.length+' / '+rows.length+' 镜':'');
    if(voiceTitle.textContent!==title)voiceTitle.textContent=title;
    const groups=[],entries=[];
    let changed=0;
    rows.forEach((row,i)=>{
      const n=i+1,v=directions[n],chapter=row.chapter||1;
      let group=groups.at(-1);
      if(group?.chapter!==chapter){
        group={chapter,start:n,end:n,count:0};
        groups.push(group);
      }
      group.end=n;
      if(!v)return;
      group.count++;
      if(valid&&first<last&&n>=first&&n<=last&&
          (v.emotion!==cueMood.value||(v.instruction||'')!==cueNote.value.trim()))changed++;
      const label=moods[v.emotion]+(v.instruction?' · '+v.instruction:'');
      const prev=entries.at(-1);
      if(n>group.start&&prev?.end===n-1&&prev.label===label)prev.end=n;
      else entries.push({start:n,end:n,label});
    });
    const signature=JSON.stringify(groups);
    if(chapterPicker.dataset.groups!==signature){
      chapterPicker.dataset.groups=signature;
      chapterPicker.replaceChildren(new Option('选择整章',''),...groups.map(g=>
        new Option('第'+g.chapter+'章 · '+g.count+'/'+(g.end-g.start+1),g.start+'-'+g.end)));
    }
    chapterPicker.value=cueKey();
    if(chapterPicker.selectedIndex<0)chapterPicker.value='';
    gap.hidden=cues.length>=rows.length;
    const choice=JSON.stringify([key,first,last,cueMood.value,cueNote.value,cues]);
    if(lastChoice!==choice){permit.checked=false;lastChoice=choice;clearAll.checked=false;resetCues.open=false}
    overwrite.hidden=!changed;
    warning.textContent=' 同意替换其中 '+changed+' 镜已有的读法';
    const missing=referenceMoods&&[...new Set(cues.map(([,v])=>moods[v.emotion]))].filter(m=>!referenceMoods.names.has(m));
    const status=!cues.length?'仅记下当前版本的读法，不启动合成。':
      !missing?'已存读法。可核验交接单，查看缺少的参考。':
      (referenceMoods.live?'':'仅核对文件，试配前请选录音台实时清单。')+
      (missing.length?'本次交接单缺少参考 · '+missing.join('、'):'本次交接单覆盖所排情绪')+'。合成前仍须复核权限。';
    if(coverage.textContent!==status)coverage.textContent=status;
    const indexKey=JSON.stringify(entries);
    if(lastIndex!==indexKey){
      lastIndex=indexKey;
      cueList.replaceChildren(...entries.map(e=>mkBtn('第'+e.start+(e.end===e.start?'':'–'+e.end)+'镜 '+e.label,
        '',()=>selectRange(e.start,e.end))));
    }
    entries.forEach((e,i)=>{
      const button=cueList.children[i];
      button.disabled=locked;
      button.setAttribute('aria-current',String(first===e.start&&last===e.end));
    });
    for(const control of [cueFrom,cueTo,cueNote,cueMood,gap,chapterPicker,permit])control.disabled=locked;
    saveCue.disabled=locked||!valid||(changed>0&&!permit.checked);
    resetCues.hidden=!cues.length;
    if(!cues.length)resetCues.open=false;
    const selected=valid?cues.filter(([n])=>first<=Number(n)&&Number(n)<=last).length:0;
    clearRange.hidden=!selected||selected===cues.length;
    clearRange.disabled=locked||clearRange.hidden;
    clearRange.textContent='仅撤回第'+(first===last?first:first+'–'+last)+'镜读法';
    clearAll.disabled=locked;
    clearCue.disabled=locked||!clearAll.checked;
  }
  const [summary, , locateRecorder, verifyReference] = refsPanel.children;
  const statusBadge = el('span','nl-mode');
  summary.append(' ',statusBadge);
  const trialStep=el('div');
  trialStep.append(el('p','nl-checkpoint','3　核对试配与镜长'),trialHint,refreshTrial,previewTrial);
  refsPanel.replaceChildren(summary,blocked,trialPanel,
    el('p','nl-checkpoint','2　核对声音参考'),verifyReference,locateRecorder,refInfo,coverage,trialStep);
  const takePanel=el('details','nl-direct-lines');
  takePanel.appendChild(el('summary','','直接使用逐句原录'));
  const choices=el('div','');
  const directTake=mkBtn('预览逐句原录','',()=>{
    if(directTake.disabled||isReplaying())return;
    const moods=Array.from(choices.querySelectorAll('select'),s=>s.value);
    refInfo.textContent='请选择当前声音身份的实时交接单。';
    run('direct-take',{moods,revision:cur.revision},
      res=>{refInfo.textContent=res.message;},
      err=>{refInfo.textContent=err.message||'未采用，请检查逐字稿及直接采用权限。';});
  });
  takePanel.append(el('p','','短段试配 · 每句选择一条不同的首选原录。须逐字一致并获准直接采用。预览会保存到本作品，撤回后停用，副本保留。'),choices,directTake);
  function syncTakes(reason){
    const locked = !!reason;
    blocked.hidden = !locked;
    if (blocked.textContent!==reason) blocked.textContent=reason;
    verifyReference.disabled=locateRecorder.disabled=refreshTrial.disabled=busy||cancelling||isReplaying();
    const received=cur?.trialPresent;
    const applied=!!cur?.plan?.length && cur.plan.every(row => row.narrationImport);
    const badge = !cur?.plan?.length ? '待分镜' : applied ? '已关联试配' :
      received ? '批次待核验' : Object.keys(cur.voiceDirections||{}).length ? '已存读法' : '待安排';
    if (statusBadge.textContent!==badge) statusBadge.textContent=badge;
    const rows=cur?.plan||[];
    syncDirection(rows,locked);
    trialPanel.hidden = trialStep.hidden = !rows.length;
    coverage.hidden=!rows.length;
    previewTrial.disabled = locked || trialPanel.hidden || received===false;
    const hint = rows.length && rows.every(row => row.narrationImport)
      ? '交接后自动匹配整稿或连续几镜。连读录音须整段替换，预览后再决定是否采用。'
      : '本机制作端交接整稿后，可先核对每句对应的镜头和时长。此操作不会启动合成。';
    const message=received===false ? '等待本机制作端交接。保存读法不会启动合成，交接后点「检查试配进度」。' :
      received ? '已有批次，预览时核对稿件、读法与权限。确认差异后才会替换声音。' : hint;
    if (trialHint.textContent !== message) trialHint.textContent = message;
    takePanel.hidden=!rows.length||rows.length>6;
    const key=JSON.stringify([cur?.id,cur?.revision]);
    if(key!==choices.dataset.key){
      choices.dataset.key=key;
      choices.replaceChildren();
      if(!takePanel.hidden)rows.forEach((r,i)=>{
        const label=el('label','',String(i+1)+' · '+r.label);
        label.style.cssText='display:grid;gap:4px;margin:8px 0;overflow-wrap:anywhere';
        const select=el('select','');
        select.setAttribute('aria-label','第'+(i+1)+'句原录情绪');
        select.append(new Option('选择原录情绪',''));
        for(const [id,name] of Object.entries(moods))
          select.append(new Option(name,id));
        select.onchange=()=>syncBusy();
        label.appendChild(select);
        choices.appendChild(label);
      });
    }
    const selectors=Array.from(choices.querySelectorAll('select'));
    const values=selectors.map(s=>s.value);
    for(const s of selectors){
      s.disabled=locked;
      for(const opt of s.options)opt.disabled=!!opt.value && s.value!==opt.value && values.includes(opt.value);
    }
    directTake.disabled=locked||takePanel.hidden||values.includes('')||new Set(values).size!==rows.length;
  }
  refsPanel.appendChild(takePanel);

  const pendingBox = el('div', 'nl-pending nl-hide');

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

  const voiceDraftBox = el('div', 'nl-vdraft nl-hide');
  const disambigBox = el('div', 'nl-disambig nl-hide');

  const sugRow = el('div', 'nl-sug');
  ['找画面变化', '找画面文字', '找人物入镜', '试剪', '作为开头', '去掉原声', '剪短一秒', ''].forEach((s) => {
    const c = el('button', `nl-chip-s${s ? '' : ' nl-hide'}`, s);
    c.type = 'button';
    c.addEventListener('click', () => {
      freezeAnchor(false);
      ta.value = ta.value ? `${ta.value.trimEnd()} ${c.textContent}` : c.textContent;
      draft.text = ta.value;
      draft.disambig = null;
      suggestions.open = false;
      renderDisambig();
      ta.focus();
    });
    sugRow.appendChild(c);
  });

  const ancRow = el('div', 'nl-anc nl-hide');
  const ancTxt = el('span', 'nl-grow');
  const ancClr = el('button', 'nl-x', '×');
  ancClr.type = 'button';
  ancClr.title = '清除冻结锚点';
  ancClr.addEventListener('click', () => { draft.anchor = null; draft.disambig = null; renderAnchor(); renderDisambig(); });
  ancRow.append(ancTxt, ancClr);

  const picksEl = el('div', 'nl-picks');
  const ta = el('textarea', 'nl-ta');
  ta.placeholder = '输入想法，输入 @ 引用素材，或按住/点按说话…';
  const actRow = el('div', 'nl-row');
  ta.setAttribute('aria-label','与导演交流');
  const bAt = mkBtn('@ 引用', '', () => setPicker(!pickerOpen, true));
  const bVoice = mkBtn('按住说话', '');
  const bTapVoice = mkBtn('点按录音', '', () => {
    if (wantRec) stopRec();
    else startRec(null, true);
  });
  const retryVoice = mkBtn('重试识别', 'nl-hide', () => { if (draft.recording) decodeVoice(draft.recording); });
  const bSend = mkBtn('发送', 'nl-pri', () => sendChat(false));
  actRow.append(bAt, bVoice, bTapVoice, retryVoice, el('span', 'nl-grow'), bSend);

  const bodyWrap = el('div', 'nl-body');
  bodyWrap.append(taskBar, pendingBox, staleBox, linksBox, planBox, refsPanel, revBar, replayCard, logEl);
  const privHint = el('div', 'nl-priv-hint', '本机输入：支持 @ 选素材与私密手记/语音，原片与手记不出本机');
  const suggestions = el('details', 'nl-tools');
  suggestions.append(el('summary', '', '常用创作指令'), sugRow);
  foot.append(privHint, voiceDraftBox, disambigBox, suggestions, ancRow, picksEl, ta, actRow);

  const publicBox = el('div', 'nl-pub-foot nl-hide');
  const pubIso = el('div', 'nl-pub-iso', '外接公开讨论 · 本地素材不外发：严禁带入原片、音频、帧、路径、私密手记、录音或 @ 引用；仅作公开讨论，不改分镜。');
  const pubUnavail = el('div', 'nl-pub-unavail nl-hide');
  const pubHistBox = el('div', 'nl-pub-hist nl-hide');
  const pubTa = el('textarea', 'nl-pub-ta');
  pubTa.maxLength = 1600;
  pubTa.placeholder = '独立输入脱敏后的公开讨论文本（最多 1600 字，不含路径、链接、密钥或 @）…';
  const pubChkWrap = el('label', 'nl-pub-chk');
  const pubChk = el('input', 'nl-pub-approve');
  pubChk.type = 'checkbox';
  pubChkWrap.append(pubChk, el('span', '', '我确认本次仅发送上方公开文本，不含任何私人素材、路径、转写或私密手记'));
  const pubErr = el('div', 'nl-pub-err nl-hide');
  const pubAct = el('div', 'nl-row');
  const pubCount = el('span', 'nl-tm', '0/1600');
  const bPubBack = mkBtn('切回本机', '', () => switchProvider('local'));
  const bPubSend = mkBtn('发送公开讨论', 'nl-pri', () => sendPublicChat(false));
  pubAct.append(pubCount, el('span', 'nl-grow'), bPubBack, bPubSend);
  publicBox.append(pubIso, pubUnavail, pubHistBox, pubTa, pubChkWrap, pubErr, pubAct);

  panel.append(hd, provBar, replayRail, replayBanner, stBar, bodyWrap, pop, foot, publicBox);
  const placePicker = () => { pop.style.bottom = window.innerWidth > 900 ? foot.offsetHeight + "px" : ""; };
  new ResizeObserver(placePicker).observe(foot);
  document.body.append(panel, tab);

  function hasPending() { return Boolean(cur?.pending && cur.pending.token); }
  function taskState() { return cur?.task?.state || 'idle'; }
  function taskPhase() { return typeof cur?.task?.phase === 'string' ? cur.task.phase : ''; }
  function isTaskRunning() { return taskState() === 'running'; }
  function isTaskWaiting() { return isTaskRunning() && taskPhase() === 'waiting'; }
  function isTaskEncoding() { return isTaskRunning() && taskPhase() === 'encoding'; }
  function isReplaying() { return replayIdx !== null && Array.isArray(cur?.dialog) && replayIdx >= 0 && replayIdx < cur.dialog.length; }
  function isIdeaMode() { return cur?.mode === '知识' || cur?.mode === 'knowledge'; }
  function shotAudioBadge(it) {
    if (it?.narrationImport) return { label: it.paperAccent ? '本机试配＋轻翻纸' : '已关联本机试配', cls: 'nl-mute is-import' };
    if (it?.mute) return { label: it.speech ? '本机旁白' : it.foley ? '纸页拟音' : '静音', cls: 'nl-mute' };
    return null;
  }
  const rangeText = nums => host().shotRanges?.(nums) ?? nums.join('、');
  function staleShotList() {
    const raw = Array.isArray(cur?.staleShots) ? cur.staleShots : [];
    const seen = new Set();
    const out = [];
    raw.forEach((v) => {
      const n = Number(v);
      if (Number.isInteger(n) && n > 0 && !seen.has(n)) { seen.add(n); out.push(n); }
    });
    return out.sort((a, b) => a - b);
  }
  function hasStaleShots() { return staleShotList().length > 0; }
  function offlineLinkCount() { return (Array.isArray(cur?.links) ? cur.links : []).filter((x) => x && x.online === false).length; }

  function validateObservation(obs) {
    if (!obs || typeof obs !== 'object') return { valid: false, reason: '条目无效', hasRange: false, hasAt: false };
    const start = Number(obs.start), end = Number(obs.end), at = Number(obs.at);
    const hasRange = Number.isFinite(start) && Number.isFinite(end) && end > start && start >= 0;
    const hasAt = Number.isFinite(at);
    if (obs.invalid === true) return { valid: false, reason: '已标记失效', start, end, at, hasRange, hasAt };
    if (!cur?.source || !obs.sourceEpoch || String(obs.sourceEpoch) !== String(cur.source)) {
      return { valid: false, reason: '来源已变更', start, end, at, hasRange, hasAt };
    }
    const refs = Array.isArray(cur?.refs) ? cur.refs : [];
    const liveRef = refs.find((r) => r && r.id === obs.id);
    if (!liveRef) return { valid: false, reason: '引用已失效', start, end, at, hasRange, hasAt };
    const qItem = (Array.isArray(cur?._queueItems) ? cur._queueItems : []).find((x) => x && x.id === obs.id);
    if (qItem && (qItem.state === 'offline' || qItem.state === 'failed' || qItem.state === 'cancelled')) {
      return { valid: false, reason: '素材不可用', start, end, at, hasRange, hasAt };
    }
    if (!hasRange || !hasAt) return { valid: false, reason: '区间无效', start, end, at, hasRange, hasAt };
    if (at < start || at > end) return { valid: false, reason: '估算点越界', start, end, at, hasRange, hasAt };
    if (Number.isFinite(+liveRef.start) && Number.isFinite(+liveRef.end)) {
      if (start < +liveRef.start - 0.05 || end > +liveRef.end + 0.05 || at < +liveRef.start - 0.05 || at > +liveRef.end + 0.05) {
        return { valid: false, reason: '估算点越界', start, end, at, hasRange, hasAt };
      }
    }
    return { valid: true, reason: '', liveRef, start, end, at, hasRange, hasAt };
  }

  function renderObservationList(container, obsList, readOnly) {
    if (!Array.isArray(obsList) || !obsList.length) return;
    const wrap = el('div', readOnly ? 'nl-rcard-sec is-readonly' : 'nl-obs-wrap');
    const words = obsList.every(o => o?.metric === 'ocr');
    wrap.appendChild(el(
      'div',
      readOnly ? 'nl-rcard-k' : 'nl-obs-note',
      obsList.every(o => o?.metric === 'presence')
        ? (readOnly ? '正脸候选 · 只读不跳转' : '正脸候选 · 点击回看，不能据此判断情绪或授权')
        : words ? (readOnly ? '本机文字候选 · 只读不跳转' : '连续采样的文字候选 · 点击回看核实') : readOnly
        ? `本轮画面变化估算 (${obsList.length} 处 · 只读不跳转，非人物动作判断)`
        : '估算画面变化（非人物动作判断，点击回看核实）'
    ));
    obsList.forEach((obs) => {
      const v = validateObservation(obs);
      const title = (obs && obs.label) || (v.liveRef && v.liveRef.label) || labelForId(obs?.id);
      const rangeStr = v.hasRange ? `${fmt(v.start)}-${fmt(v.end)}` : '--:--';
      const atStr = v.hasAt ? `约 ${fmt(v.at)}` : '约 --:--';
      const mStr = metricLabel(obs?.metric, obs?.value);
      if (readOnly) {
        const card = el('div', 'nl-obs-ro');
        const r1 = el('div', 'nl-obs-row');
        r1.append(el('span', 'nl-grow', title), el('span', `nl-tag${v.valid ? '' : ' is-warn'}`, v.valid ? '只读' : v.reason));
        const r2 = el('div', 'nl-obs-row');
        r2.append(el('span', 'nl-tm', `${rangeStr} · ${atStr}`), el('span', 'nl-tag is-priv', mStr));
        card.append(r1, r2);
        wrap.appendChild(card);
        return;
      }
      const btn = el('button', `nl-obs-btn${v.valid ? '' : ' is-invalid'}`);
      btn.type = 'button';
      btn.disabled = !v.valid || isReplaying();
      const r1 = el('div', 'nl-obs-row');
      r1.append(
        el('span', 'nl-grow', title),
        el('span', `nl-tag${v.valid ? '' : ' is-warn'}`, v.valid ? '回跳' : v.reason)
      );
      const r2 = el('div', 'nl-obs-row');
      r2.append(el('span', 'nl-tm', `${rangeStr} · ${atStr}`), el('span', 'nl-tag is-priv', mStr));
      btn.append(r1, r2);
      if (v.valid) {
        btn.addEventListener('click', () => {
          if (isReplaying()) return;
          const live = validateObservation(obs);
          if (!live.valid) { renderDialog(false); return; }
          host().jump && host().jump({ id: obs.id, start: live.start, end: live.end, at: live.at, poster: live.liveRef.poster });
          if (window.innerWidth <= 900 && !collapsed) {
            collapsed = true;
            userOpenedNarrow = false;
            syncOpen();
          }
        });
      }
      wrap.appendChild(btn);
    });
    container.appendChild(wrap);
  }

  function validatePublicText(txt) {
    const t = String(txt || '').trim();
    if (!t) return '';
    if (t.length > 1600) return '公开文本超过 1600 字上限。';
    if (PUBLIC_BLOCK_RE.test(t)) return '公开输入框禁止包含本地路径、斜杠、链接、密钥或 @ 引用，请改用纯脱敏文字。';
    return '';
  }

  function eligiblePublicTurns() {
    if (activeProvider === 'local') return [];
    const list = Array.isArray(cur?.dialog) ? cur.dialog : [];
    const out = [];
    list.forEach((d, idx) => {
      if (!d || typeof d !== 'object') return;
      const eng = d.engine;
      if (!eng || typeof eng !== 'object' || eng.provider !== activeProvider) return;
      if ((Array.isArray(d.refs) && d.refs.length) || d.anchor) return;
      const rid = typeof d.requestId === 'string' ? d.requestId : '';
      if (!/^[a-zA-Z0-9_-]{12,80}$/.test(rid)) return;
      if (!d.user || !d.answer) return;
      out.push({ idx, turnNum: idx + 1, rid, user: String(d.user), answer: String(d.answer), model: eng.model || activeProvider });
    });
    return out;
  }

  function selectedPublicHistoryIds() {
    if (!publicHistEnabled) return [];
    const eligible = eligiblePublicTurns();
    const out = [];
    eligible.forEach((t) => {
      if (publicHistSelected.has(t.rid) && out.length < 3) out.push(t.rid);
    });
    return out;
  }

  function resetPublicComposer() {
    pubTa.value = '';
    pubChk.checked = false;
    publicHistEnabled = false;
    publicHistSelected.clear();
    publicReqId = '';
    publicErrMsg = '';
    renderProviderUI();
  }

  function switchProvider(id) {
    if (!PROVIDERS.some((p) => p.id === id)) return;
    const prev = activeProvider;
    activeProvider = id;
    if (id !== 'local') {
      setPicker(false);
      abortRec();
      if (prev !== id) {
        pubTa.value = '';
        pubChk.checked = false;
        publicHistEnabled = false;
        publicHistSelected.clear();
        publicReqId = '';
        publicErrMsg = '';
      }
    } else {
      publicHistEnabled = false;
      publicHistSelected.clear();
      publicErrMsg = '';
    }
    renderProviderUI();
    syncBusy();
    updateTabBadge();
  }

  function renderPublicHistoryUI(codexBlocked) {
    pubHistBox.textContent = '';
    const eligible = eligiblePublicTurns();
    if (codexBlocked || !eligible.length) {
      pubHistBox.classList.add('nl-hide');
      return;
    }
    const validSet = new Set(eligible.map((t) => t.rid));
    [...publicHistSelected].forEach((rid) => { if (!validSet.has(rid)) publicHistSelected.delete(rid); });
    pubHistBox.classList.remove('nl-hide');
    const pName = PROVIDERS.find((x) => x.id === activeProvider)?.label || activeProvider;
    const pickedIds = selectedPublicHistoryIds();

    const head = el('div', 'nl-pub-hhead');
    const lbl = el('label', 'nl-pub-chk');
    const master = el('input');
    master.type = 'checkbox';
    master.className = 'nl-pub-hist-toggle';
    master.checked = publicHistEnabled;
    master.disabled = busy || cancelling;
    master.addEventListener('change', () => {
      publicHistEnabled = master.checked;
      publicReqId = '';
      publicHistSelected.clear();
      if (publicHistEnabled) {
        eligible.slice(-3).forEach((t) => publicHistSelected.add(t.rid));
      }
      renderProviderUI();
    });
    lbl.append(master, el('span', '', `携带同工程 ${pName} 公开上文（默认不携带，最多 3 轮）`));
    head.append(lbl, el('span', 'nl-tm', publicHistEnabled ? `已选 ${pickedIds.length}/3` : `可选 ${eligible.length} 轮`));
    pubHistBox.appendChild(head);

    if (publicHistEnabled) {
      const listEl = el('div', 'nl-pub-hlist');
      eligible.forEach((t) => {
        const checked = publicHistSelected.has(t.rid);
        const item = el('label', 'nl-pub-hitem');
        item.title = `R${t.turnNum}（${t.model}）\n问：${t.user}\n答：${t.answer}`;
        const cb = el('input');
        cb.type = 'checkbox';
        cb.className = 'nl-pub-hitem-cb';
        cb.dataset.rid = t.rid;
        cb.checked = checked;
        cb.disabled = busy || cancelling || (!checked && pickedIds.length >= 3);
        cb.addEventListener('change', () => {
          publicReqId = '';
          if (cb.checked) {
            if (selectedPublicHistoryIds().length < 3) publicHistSelected.add(t.rid);
          } else {
            publicHistSelected.delete(t.rid);
          }
          renderProviderUI();
        });
        const txt = el('div', 'nl-pub-htxt');
        txt.append(
          el('span', '', `R${t.turnNum} 问：${t.user}`),
          el('small', '', `答：${t.answer}`)
        );
        item.append(cb, txt);
        listEl.appendChild(item);
      });
      pubHistBox.appendChild(listEl);
    }
  }

  function renderProviderUI() {
    const codexOk = isCodexReady();
    PROVIDERS.forEach((p) => {
      const b = provBtns.get(p.id);
      if (!b) return;
      const on = activeProvider === p.id;
      const unavail = p.id === 'codex' && !codexOk;
      b.classList.toggle('is-on', on);
      b.classList.toggle('is-unavail', unavail);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.textContent = unavail ? 'Codex(未连)' : p.label;
    });

    const isExt = activeProvider !== 'local';
    const replaying = isReplaying();
    foot.classList.toggle('nl-hide', isExt || replaying);
    publicBox.classList.toggle('nl-hide', !isExt || replaying);
    if (!isExt) return;

    const codexBlocked = activeProvider === 'codex' && !codexOk;
    pubUnavail.textContent = '';
    pubUnavail.classList.toggle('nl-hide', !codexBlocked);
    if (codexBlocked) {
      pubUnavail.append(
        el('strong', '', 'Codex 尚未连接 · 当前不可用'),
        el('span', '', '不会自动改由其他模型代答。请切回本机导演，或连接真实 Codex 后再试。'),
        (() => {
          const r = el('div', 'nl-row');
          r.appendChild(mkBtn('切回本机导演', 'nl-pri', () => switchProvider('local')));
          return r;
        })()
      );
    }

    pubTa.disabled = codexBlocked || busy || cancelling;
    pubChk.disabled = codexBlocked || busy || cancelling;
    renderPublicHistoryUI(codexBlocked);
    const raw = pubTa.value;
    const trimmed = raw.trim();
    pubCount.textContent = `${raw.length}/1600`;
    const scopeErr = validatePublicText(raw);
    const errText = scopeErr || publicErrMsg;
    pubErr.textContent = '';
    pubErr.classList.toggle('nl-hide', !errText);
    if (errText) {
      pubErr.appendChild(el('span', '', errText));
      if (!scopeErr && publicErrMsg && !codexBlocked && trimmed && pubChk.checked) {
        const er = el('div', 'nl-row');
        er.append(
          mkBtn('重试本次', 'nl-warn', () => sendPublicChat(true)),
          mkBtn('切回本机导演', '', () => switchProvider('local'))
        );
        pubErr.appendChild(er);
      }
    }
    bPubSend.disabled = codexBlocked || busy || cancelling || !trimmed || !pubChk.checked || Boolean(scopeErr);
    const pName = PROVIDERS.find((x) => x.id === activeProvider)?.label || activeProvider;
    bPubSend.textContent = codexBlocked ? 'Codex 不可用' : `发给 ${pName}（公开）`;
  }

  function enterReplay(idx) {
    const list = Array.isArray(cur?.dialog) ? cur.dialog : [];
    if (idx == null || idx < 0 || idx >= list.length) {
      replayIdx = null;
    } else {
      replayIdx = idx;
      setPicker(false);
    }
    renderReplay();
    renderProviderUI();
    syncBusy();
    updateTabBadge();
  }

  function renderReplay() {
    const list = Array.isArray(cur?.dialog) ? cur.dialog : [];
    if (replayIdx !== null && (replayIdx < 0 || replayIdx >= list.length)) replayIdx = null;
    const on = replayIdx !== null;
    panel.classList.toggle('is-replay', on);
    replayRail.textContent = '';
    replayRail.classList.toggle('nl-hide', !list.length);
    if (list.length) {
      replayRail.appendChild(el('span', 'nl-rrail-lbl', '轮次'));
      const hasPub = list.some((d) => isPublicTurn(d));
      const hasLoc = list.some((d) => !isPublicTurn(d));
      if (!hasPub) replayFilter = 'all';
      list.forEach((d, idx) => {
        const pub = isPublicTurn(d);
        if (replayFilter === 'public' && !pub && replayIdx !== idx) return;
        const b = el('button', `nl-rbtn${pub ? ' is-pub-rbtn' : ''}${replayIdx === idx ? ' is-replay-on' : ''}`, `R${idx + 1}`);
        b.type = 'button';
        b.title = `只读回放第 ${idx + 1} 轮（${engineSummary(d)}）`;
        b.addEventListener('click', () => enterReplay(idx));
        replayRail.appendChild(b);
      });
      const bNow = el('button', `nl-rbtn${replayIdx === null ? ' is-on' : ''}`, '当前');
      bNow.type = 'button';
      bNow.addEventListener('click', () => enterReplay(null));
      replayRail.appendChild(bNow);
      if (hasPub && hasLoc) {
        const bF = el('button', `nl-rfilter${replayFilter === 'public' ? ' is-on' : ''}`, replayFilter === 'public' ? '仅公开' : '全部');
        bF.type = 'button';
        bF.title = '切换轮次筛选（只读视图）';
        bF.addEventListener('click', () => {
          replayFilter = replayFilter === 'public' ? 'all' : 'public';
          renderReplay();
        });
        replayRail.appendChild(bF);
      }
    }

    replayBanner.textContent = '';
    replayBanner.classList.toggle('nl-hide', !on);
    replayCard.textContent = '';
    replayCard.classList.toggle('nl-hide', !on);
    logEl.classList.toggle('nl-hide', on);
    if (!on) return;

    const d = list[replayIdx] || {};
    replayBanner.appendChild(el('span', '', `正在回放第 ${replayIdx + 1}/${list.length} 轮 · 只读不执行`));
    const nav = el('div', 'nl-row');
    const bPrev = mkBtn('上一轮', '', () => enterReplay(replayIdx - 1));
    bPrev.disabled = replayIdx <= 0;
    const bNext = mkBtn('下一轮', '', () => enterReplay(replayIdx + 1));
    bNext.disabled = replayIdx >= list.length - 1;
    const bExit = mkBtn('返回当前', 'nl-pri', () => enterReplay(null));
    nav.append(bPrev, bNext, bExit);
    replayBanner.appendChild(nav);

    const metaRow = el('div', 'nl-row');
    metaRow.appendChild(el('span', `nl-tag${isPublicTurn(d) ? ' is-pub' : ''}`, isPublicTurn(d) ? '公开讨论' : '本机执行'));
    metaRow.appendChild(el('span', 'nl-tag', engineSummary(d)));
    if (d.revision) metaRow.appendChild(el('span', 'nl-tm', `修订 ${String(d.revision).slice(0, 8)}`));
    if (d.state === 'apply') metaRow.appendChild(el('span', 'nl-tag is-state', '已采用'));
    else if (d.state === 'discard') metaRow.appendChild(el('span', 'nl-tag is-warn', '已放弃'));
    const adoptMatch = !isPublicTurn(d) && typeof d.user === 'string' && /^采用R(\d+)为分镜/.exec(d.user.trim());
    if (adoptMatch) metaRow.appendChild(el('span', 'nl-tag is-pub', `源自 R${adoptMatch[1]}`));
    replayCard.appendChild(metaRow);
    const engine = d.engine;
    if (engine && typeof engine === 'object') {
      const stats = [];
      const measured = n => Number.isFinite(n) && n >= 0;
      if (measured(engine.first_content_ms)) stats.push(`接口首段 ${engine.first_content_ms} ms`);
      if (!engine.provider && measured(engine.first)) stats.push(`本机推理首字 ${engine.first} ms`);
      if (engine.warm === false && measured(engine.loadMs)) stats.push(`冷载 ${engine.loadMs} ms`);
      if (measured(engine.wall_ms)) stats.push(`整轮 ${engine.wall_ms} ms`);
      if (measured(engine.tokens)) stats.push(`${engine.tokens} tokens`);
      if (stats.length) replayCard.appendChild(el('div', 'nl-tm', stats.join(' · ')));
    }

    if (Array.isArray(d.publicHistoryIds) && d.publicHistoryIds.length) {
      const hSec = el('div', 'nl-rcard-sec is-readonly');
      const labels = d.publicHistoryIds.map((rid) => {
        const hit = list.findIndex((x) => x && x.requestId === rid);
        return hit >= 0 ? `R${hit + 1}` : String(rid).slice(0, 8);
      });
      hSec.append(el('span', 'nl-rcard-k', '本轮延续的公开上文（只读）'), el('div', 'nl-tm', labels.join(' → ')));
      replayCard.appendChild(hSec);
    }

    const uSec = el('div', 'nl-rcard-sec');
    uSec.append(el('span', 'nl-rcard-k', '创作者输入'), el('div', '', d.user || '（空）'));
    replayCard.appendChild(uSec);

    const aSec = el('div', 'nl-rcard-sec');
    aSec.append(el('span', 'nl-rcard-k', '导演回应'), el('div', '', d.answer || '（无）'));
    appendCover(aSec, d);
    replayCard.appendChild(aSec);

    const refs = Array.isArray(d.refs) ? d.refs : [];
    const anc = d.anchor && d.anchor.id != null ? d.anchor : null;
    if (refs.length || anc) {
      const rSec = el('div', 'nl-rcard-sec is-readonly');
      rSec.appendChild(el('span', 'nl-rcard-k', '本轮引用与起说位置（只读）'));
      const rRow = el('div', 'nl-row');
      refs.forEach((r) => {
        const lbl = typeof r === 'string' ? r : (r.label || labelForId(r.id));
        const rng = r && r.start != null && r.end != null ? ` ${fmt(r.start)}-${fmt(r.end)}` : '';
        rRow.appendChild(el('span', 'nl-tag', `@${lbl}${rng}`));
      });
      if (anc) {
        rRow.appendChild(el('span', 'nl-tag is-priv', `起说 ${labelForId(anc.id)} @ ${fmt(anc.at)}`));
      }
      rSec.appendChild(rRow);
      replayCard.appendChild(rSec);
    }

    if (Array.isArray(d.plan) && d.plan.length) {
      const pSec = el('div', 'nl-rcard-sec is-readonly');
      pSec.appendChild(el('span', 'nl-rcard-k', `本轮分镜快照 (${d.plan.length} 镜 · 只读，不执行修改)`));
      const film = d.matchesExport === true && d.state === 'apply' &&
        cur.shotPlayback?.revision === cur.revision &&
        cur.shotPlayback?.starts?.length === d.plan.length ? cur.shotPlayback : null;
      if (film) pSec.appendChild(el('span', 'nl-tm', '与当前成片分镜相同，点时间查看对应成片'));
      d.plan.forEach((it, i) => {
        const row = el('div', 'nl-row');
        const badge = shotAudioBadge(it);
        row.append(
          el('span', 'nl-grow', `${i + 1}. ${it.label || it.id}`),
          ...(badge ? [el('span', badge.cls, badge.label)] : []),
          el('span', 'nl-tm', `${fmt(it.start)}-${fmt(it.end)}`)
        );
        if (film) {
          const start = film.starts[i] / 30;
          const jump = mkBtn('成片 ' + fmt(start), '', () => {
            if (!isReplaying() || cur.shotPlayback !== film || cur.dialog[replayIdx] !== d) return;
            host().jump?.({id:'v' + film.film, start});
            if (window.innerWidth <= 900 && !collapsed) {
              collapsed = true;
              userOpenedNarrow = false;
              syncOpen();
            }
          });
          jump.setAttribute('aria-label', '查看对应成片第' + (i+1) + '镜 ' + fmt(start));
          row.appendChild(jump);
        }
        pSec.appendChild(row);
      });
      replayCard.appendChild(pSec);
    }
    renderObservationList(replayCard, d.observations, true);
    bodyWrap.scrollTop = 0;
  }

  function updateTabBadge() {
    const off = offlineLinkCount();
    const parts = ['导演台'];
    let warn = false;
    if (isReplaying()) { parts.push(`回放 R${replayIdx + 1}`); }
    else if (hasStaleShots()) { parts.push(`第${rangeText(staleShotList())}镜失效`); warn = true; }
    else if (hasPending()) { parts.push('待确认改动'); warn = true; }
    else if (isTaskWaiting()) { parts.push('自动等待中'); }
    else if (isTaskEncoding()) { parts.push('导出编码中'); }
    else if (isTaskRunning()) { parts.push('导出中'); }
    else if (taskState() === 'interrupted') { parts.push('导出已中断'); warn = true; }
    else if (taskState() === 'failed') { parts.push('导出失败'); warn = true; }
    else if (off > 0) { parts.push(`${off}断链`); warn = true; }
    else if (activeProvider !== 'local') { parts.push(PROVIDERS.find((x) => x.id === activeProvider)?.label || activeProvider); }
    else { parts.push('展开'); }
    tab.textContent = parts.join(' · ');
    tab.classList.toggle('nl-tab-warn', warn);
  }

  function syncOpen() {
    const show = Boolean(cur);
    panel.classList.toggle('nl-hide', !show || collapsed);
    panel.classList.toggle('nl-tall', tall);
    bTall.textContent = tall ? '半屏' : '加高';
    tab.classList.toggle('nl-hide', !show || !collapsed);
    document.body.classList.toggle('director-open', show && !collapsed);
    document.body.classList.toggle('director-tall', show && !collapsed && tall);
    updateTabBadge();
  }

  function setStatus(msg, showCancel) {
    stTxt.textContent = msg || '';
    bCancel.classList.toggle('nl-hide', !showCancel);
    stBar.classList.toggle('nl-hide', !msg && !showCancel);
  }

  function clearTaskPhaseTimer() {
    if (taskPhaseTimer) { clearInterval(taskPhaseTimer); taskPhaseTimer = null; }
    taskPhaseKey = '';
    taskPhaseStartedAt = 0;
    taskPhaseTimerEl = null;
  }

  function stopTimers() {
    if (elapsedTimer) { clearInterval(elapsedTimer); elapsedTimer = null; }
    if (taskPollTimer) { clearInterval(taskPollTimer); taskPollTimer = null; }
    clearTaskPhaseTimer();
  }

  function startElapsed(label) {
    runStartedAt = Date.now();
    runLabel = label || '处理中…';
    if (elapsedTimer) clearInterval(elapsedTimer);
    setStatus(runLabel, true);
    elapsedTimer = setInterval(() => {
      if (!busy) { clearInterval(elapsedTimer); elapsedTimer = null; return; }
      const sec = Math.floor((Date.now() - runStartedAt) / 1000);
      setStatus(sec >= 2 ? `${runLabel} (${sec}s)` : runLabel, true);
    }, 1000);
  }

  function syncTaskPolling() {
    if (cur && (isTaskRunning() || cancelling) && host().refresh && !busy) {
      if (!taskPollTimer) {
        taskPollTimer = setInterval(() => {
          if (!cur || document.hidden) return;
          if (!isTaskRunning() && !cancelling) { clearInterval(taskPollTimer); taskPollTimer = null; return; }
          host().refresh().catch(() => {});
        }, 2500);
      }
    } else if (taskPollTimer) {
      clearInterval(taskPollTimer);
      taskPollTimer = null;
    }
  }

  window.dirBriefChanged = id => { if (id === cur?.id) syncBusy(); };
  function syncBusy() {
    const lockedByTask = isTaskRunning() || cancelling;
    const lockedByPending = hasPending();
    const lockedByReplay = isReplaying();
    const staleList = staleShotList();
    const lockedByStale = staleList.length > 0;
    [bLink, bUndo, bRedo, bSend].forEach((b) => { b.disabled = busy || cancelling || lockedByReplay; });
    const editingBrief = cur && host().briefPending?.(cur.id);
    const reason = lockedByReplay ? '正在回放。退出回放后才能修改。' :
      editingBrief ? '构思尚未保存。请先保存或还原构思。' :
      lockedByStale ? '依据有变，请在构思中核对第 '+rangeText(staleList)+' 镜。' :
      lockedByPending ? '有待确认的改动，请先采用或放弃差异。' :
      lockedByTask ? '导出任务尚未结束，请稍后再调整。' :
      busy ? '正在处理上一项操作，完成后可继续。' :
      !cur?.revision ? '先确认一版分镜，即可按镜头安排读法。' : '';
    const repair=document.getElementById('repairSource');
    if (repair) repair.disabled = busy || cancelling || lockedByReplay || lockedByTask ||
      lockedByPending || editingBrief || !document.getElementById('repairLine').value;
    const retry=taskBar.querySelector('[data-retry-export]');
    if (retry) retry.disabled=!!reason;
    bRender.disabled = !!reason;
    syncTakes(reason);
    bRender.classList.toggle('nl-pri', !bRender.disabled);
    bVoice.disabled = busy || cancelling || lockedByReplay;
    bTapVoice.disabled = busy || cancelling || lockedByReplay;
    retryVoice.disabled = busy || cancelling || lockedByReplay;
    [...pendingBox.querySelectorAll('button'), ...linksBody.querySelectorAll('button'), ...logEl.querySelectorAll('.nl-adopt-btn')].forEach((b) => {
      b.disabled = busy || cancelling || lockedByReplay || (b.classList.contains('nl-adopt-btn') && lockedByPending);
    });
    revTxt.title = cur?.revision ? `版本 ${cur.revision}` : '';
    if (lockedByReplay) {
      revTxt.textContent = '回放中 · 只读不执行';
    } else if (editingBrief) {
      revTxt.textContent = '构思修改中 · 保存或还原后再导出';
    } else if (lockedByStale) {
      revTxt.textContent = `来源失效（第 ${rangeText(staleList)} 镜）· 已阻止导出`;
    } else if (lockedByPending) {
      revTxt.textContent = '有待确认差异 · 暂禁导出';
    } else if (lockedByTask) {
      revTxt.textContent = cancelling
        ? '正在中断 · 暂禁导出'
        : (isTaskWaiting() ? '自动等待中 · 暂禁重复导出' : (isTaskEncoding() ? '正在导出编码…' : '导出进行中…'));
    } else if (cur?.revision) {
      const accents = cur.plan?.filter(s => s.narrationImport && s.paperAccent).length;
      revTxt.textContent = accents ? `本机试配 · ${accents} 镜轻翻纸` : cur?.plan?.some(s => s.narrationImport)
        ? '方案就绪 · 已关联本机试配'
        : cur?.plan?.some(s => s.speech)
          ? '方案就绪 · 本机旁白'
          : cur?.plan?.some(s => s.foley)
            ? '方案就绪 · 纸页拟音'
            : `方案就绪 · ${cur?.audio ? '成片原声已允许' : '成片默认静音'}`;
    } else {
      revTxt.textContent = '待生成方案';
    }
    renderProviderUI();
  }

  function freezeAnchor(force) {
    if (draft.anchor && !(force && !draft.text.trim())) return;
    const a = host().anchor && host().anchor();
    if (a && a.id != null) draft.anchor = { ...a };
    renderAnchor();
  }

  function labelForId(id) {
    const ref = cur?.refs?.find((r) => r.id === id);
    if (ref?.label) return ref.label;
    const idx = (cur?.plan || []).findIndex((p) => p.id === id);
    if (idx >= 0) return `第${idx + 1}镜 · ${cur.plan[idx].label || id}`;
    return id === 'v0' ? '当前成片' : String(id || '当前段');
  }

  function renderAnchor() {
    const a = draft.anchor;
    ancRow.classList.toggle('nl-hide', !a);
    if (a) ancTxt.textContent = `起说位置 · ${labelForId(a.id)} @ ${fmt(a.at)}`;
  }

  function renderLinks() {
    const links = Array.isArray(cur?.links) ? cur.links : [];
    const off = offlineLinkCount();
    bLink.textContent = links.length ? (off ? `外链 ${links.length}·${off}断` : `外链 ${links.length}`) : '外链';
    bLink.classList.toggle('nl-dan', off > 0);
    linksBox.classList.toggle('nl-hide', !links.length);
    if (!links.length) return;
    linksSum.textContent = '';
    linksSum.classList.toggle('has-off', off > 0);
    linksSum.append(
      el('span', '', off ? `外部来源 (${links.length} · ${off} 断链)` : `外部来源 (${links.length} · 全部在线)`),
      el('span', 'nl-tm', `成片原声：${cur?.audio ? '已允许' : '默认静音'}`)
    );
    if (off > 0 && !linksBox.dataset.userToggled) linksBox.open = true;

    linksBody.textContent = '';
    const meta = el('div', 'nl-lmeta');
    meta.append(
      el('span', '', '本机回看默认有声；原声开关仅控制导出成片'),
      mkBtn('+ 目录', '', () => run('link', {})),
      mkBtn('+ 文件', '', () => run('file', {}))
    );
    linksBody.appendChild(meta);

    links.forEach((lk) => {
      const row = el('div', `nl-lrow${lk.online ? '' : ' is-off'}`);
      row.append(
        el('span', 'nl-ltag', lk.file ? '文件' : '目录'),
        el('span', 'nl-grow', lk.label || `来源 ${lk.index}`),
        el('span', `nl-lstate${lk.online ? '' : ' is-off'}`, lk.online ? '已连' : '断链')
      );
      const bRe = mkBtn('重连', lk.online ? '' : 'nl-warn', () => run('relink', { index: lk.index }));
      const bUn = mkBtn('撤权', 'nl-dan', () => run('unlink', { index: lk.index }));
      bRe.disabled = busy || cancelling;
      bUn.disabled = busy || cancelling;
      row.append(bRe, bUn);
      linksBody.appendChild(row);
    });
  }

  function renderTask() {
    const t = cur?.task;
    const st = t?.state || 'idle';
    const ph = typeof t?.phase === 'string' ? t.phase : '';
    const waiting = st === 'running' && ph === 'waiting';
    const encoding = st === 'running' && ph === 'encoding';
    const previousExport = st === 'done' && !host().currentExport?.(cur);
    const justFinished = prevTaskState === 'running' && st === 'done' && !previousExport && !host().briefPending?.(cur.id) && !wantRec && !isReplaying();
    prevTaskState = st;
    taskBar.textContent = '';
    taskBar.className = 'nl-task';
    const doneKey = String(cur?.revision) + ':' + (t?.message || 'done') + ':' + (cur?.films?.length || 0);
    if (!t || st === 'idle' || (st === 'done' && doneKey === dismissedDoneMsg)) {
      clearTaskPhaseTimer();
      taskBar.classList.add('nl-hide');
      syncTaskPolling();
      return;
    }
    taskBar.classList.add(waiting ? 'is-waiting' : `is-${st}`);
    const hdRow = el('div', 'nl-task-hd');
    const titleMap = { running: '导出进行中', interrupted: '导出已中断', failed: '导出失败', done: previousExport ? '当前修改尚未导出' : '导出完成' };
    const titleText = waiting ? '自动等待中 · 将自动继续' : (encoding ? '正在导出编码' : (titleMap[st] || st));
    if (st === 'running') {
      const ttl = el('span', 'nl-task-ttl');
      ttl.append(el('span', 'nl-tdot'), el('span', '', titleText));
      hdRow.appendChild(ttl);
    } else {
      hdRow.appendChild(el('span', '', titleText));
    }
    const act = el('div', 'nl-row');
    if (st === 'running') {
      const bRef = mkBtn('刷新', '', () => host().refresh && host().refresh());
      const bStop = mkBtn(cancelling ? '中断中…' : (waiting ? '取消等待' : '中断'), 'nl-dan', handleCancel);
      bStop.disabled = cancelling;
      act.append(bRef, bStop);
    } else if (st === 'interrupted' || st === 'failed') {
      const bRetry = mkBtn('重试导出', 'nl-pri', () => cur && run('render', { revision: cur.revision || '' }));
      bRetry.dataset.retryExport='true';
      bRetry.disabled = bRender.disabled;
      const bRef = mkBtn('刷新', '', () => host().refresh && host().refresh());
      act.append(bRetry, bRef);
    } else if (st === 'done') {
      if (Array.isArray(cur?.films) && cur.films.length && host().playLatest) {
        act.append(mkBtn(previousExport ? '播放上次导出' : '立即播放', 'nl-pri', () => host().playLatest()));
      }
      act.append(mkBtn('打开位置', '', () => run('reveal', Array.isArray(cur?.films) && cur.films.length ? { film: cur.films.length - 1 } : {})));
      act.append(mkBtn('隐藏提示', '', () => { dismissedDoneMsg = doneKey; renderTask(); }));
    }
    hdRow.appendChild(act);
    taskBar.appendChild(hdRow);
    const msg = previousExport ? (cur.films?.length ? '上次导出仍保留。请核对当前方案后再确认导出。' : '未找到已登记的成片，请先刷新作品核对导出记录。') : t.message || (
      waiting ? '正在自动等待条件就绪后继续，无需重复点击。' :
      encoding ? '正在本机编码生成成片。' :
      st === 'running' ? '正在本机生成成片。' :
      st === 'interrupted' ? '已停止导出，原片、当前方案与已有成片均已保留。' :
      st === 'done' ? '成片已导出，可直接播放或打开所在位置。' : ''
    );
    if (msg) taskBar.appendChild(el('div', 'nl-task-msg', msg));
    if (st === 'running') {
      const cumulative = Number.isSafeInteger(t.elapsedSeconds);
      const pKey = cur.id + ':' + (cumulative ? 'total' : ph);
      if (taskPhaseKey !== pKey) {
        taskPhaseKey = pKey;
        taskPhaseStartedAt = Date.now();
      }
      if(cumulative) taskPhaseStartedAt = Date.now() - t.elapsedSeconds*1000;
      const prefix = cumulative ? '累计 ' : '本页已用 ';
      const fmtElapsed = () => prefix + fmt(Math.floor((Date.now() - taskPhaseStartedAt) / 1000));
      const sub = el('div', 'nl-task-sub');
      const note = el('span', '', waiting
        ? '可以继续回看。草稿暂存，取消等待后可修改分镜。'
        : '可以继续回看。导出结束后再保存修改。');
      const tm = el('span', 'nl-tm', fmtElapsed());
      taskPhaseTimerEl = tm;
      sub.append(note, tm);
      taskBar.appendChild(sub);
      if (!taskPhaseTimer) {
        taskPhaseTimer = setInterval(() => {
          if (!cur || !isTaskRunning() || !taskPhaseTimerEl) { clearTaskPhaseTimer(); return; }
          const pre = Number.isSafeInteger(cur.task?.elapsedSeconds) ? '累计 ' : '本页已用 ';
          taskPhaseTimerEl.textContent = pre + fmt(Math.floor((Date.now() - taskPhaseStartedAt) / 1000));
        }, 1000);
      }
    } else {
      clearTaskPhaseTimer();
      if (st === 'interrupted' || st === 'failed') {
        taskBar.appendChild(el('div', 'nl-tm', '保留项：原片、当前分镜方案与已有成片均未受影响。'));
      }
    }
    syncTaskPolling();
    if (justFinished && Array.isArray(cur?.films) && cur.films.length && host().playLatest) {
      host().playLatest();
    }
  }

  function sumDuration(list) {
    let total = 0, valid = false;
    (Array.isArray(list) ? list : []).forEach((it) => {
      if (Number.isFinite(+it?.start) && Number.isFinite(+it?.end) && +it.end > +it.start) {
        total += (+it.end - +it.start);
        valid = true;
      }
    });
    return valid ? total : null;
  }

  function renderPending() {
    const p = cur?.pending;
    pendingBox.textContent = '';
    panel.classList.toggle('has-pending', Boolean(p && p.token));
    if (!p || !p.token) {
      pendingBox.classList.add('nl-hide');
      return;
    }
    pendingBox.classList.remove('nl-hide');
    bodyWrap.scrollTop = 0;
    const origPlan = Array.isArray(cur?.plan) ? cur.plan : [];
    const nextPlan = Array.isArray(p.plan) ? p.plan : [];
    const changes = Array.isArray(p.changes) ? p.changes : [];
    const d0 = sumDuration(origPlan), d1 = sumDuration(nextPlan);
    let durText = '';
    if (d0 != null && d1 != null) {
      const diff = d1 - d0;
      const sign = diff > 0 ? '+' : '';
      durText = ` · 时长 ${fmt(d0)}→${fmt(d1)} (${sign}${diff.toFixed(1)}s)`;
    }

    const head = el('div', 'nl-pending-hd');
    head.append(
      el('span', '', `改动差异预览 (${changes.length} 项)`),
      el('span', 'nl-tm', `${origPlan.length}→${nextPlan.length} 镜${durText}`)
    );
    pendingBox.appendChild(head);
    if (isIdeaMode()) {
      const voiced = shot => shot.speech || shot.narrationImport || shot.foley;
      const retained = new Set(nextPlan.filter(voiced).map(shot=>shot.id));
      const removed = origPlan.filter(shot=>voiced(shot) && !retained.has(shot.id)).length;
      if (removed) pendingBox.append(el('p','nl-block-reason',
        '采用后有 '+removed+' 镜不再保留原声音。只想改一句时，请放弃整稿替换，改用局部修改。'));
    }

    // Show the proposed motion without touching the adopted script or player.
    if (!p.stale && !hasStaleShots() && origPlan.length === nextPlan.length &&
        nextPlan.every((s,i) => ['id','label','chapter'].every(k => s[k] === origPlan[i][k]))) {
      const chapters = new Map();
      nextPlan.forEach((shot,i) => {
        if (!shot.chapter) return;
        if (!chapters.has(shot.chapter)) chapters.set(shot.chapter, []);
        chapters.get(shot.chapter).push({shot, number:i+1});
      });
      for (const group of chapters.values()) {
        if (group.some(g => g.shot.artCue) || !group.some(({shot,number}) => {
          const old = origPlan[number-1];
          return shot.scene && (shot.scene !== old.scene || shot.sceneVersion !== old.sceneVersion);
        })) continue;
        const view = el('div','');
        host().previewChapter?.(view, group);
        if (view.childElementCount) pendingBox.appendChild(view);
      }
    }

    if (changes.length) {
      const ul = el('ul', 'nl-pending-list');
      changes.forEach((line) => ul.appendChild(el('li', '', line)));
      const justDrawing = pendingBox.querySelector('.scene-preview') &&
        nextPlan.every((shot,i) => {
          const old = origPlan[i];
          return [...new Set([...Object.keys(shot), ...Object.keys(old)])]
            .every(k => k === 'scene' || k === 'sceneVersion' ||
              JSON.stringify(shot[k]) === JSON.stringify(old[k]));
        });
      if (justDrawing) {
        const details = el('details','nl-pending-plan');
        details.append(el('summary','','仅换画面，保留文稿、声音和时长 · 逐镜明细'),ul);
        pendingBox.appendChild(details);
      } else pendingBox.appendChild(ul);
    } else {
      pendingBox.appendChild(el('div', 'nl-tm', '分镜方案有待确认改动，原分镜已保留。'));
    }

    if(changes.length===1 && origPlan.length===nextPlan.length && !hasStaleShots()){
      nextPlan.forEach((shot,i)=>{
        const old=origPlan[i];
        if(shot.artCue && (shot.artCue!==old.artCue || shot.artTurn!==old.artTurn || shot.sceneVersion!==old.sceneVersion)){
          const view=el('div','');
          pendingBox.appendChild(view);
          host().previewInsert?.(view,shot,i+1);
        }
      });
    }
    if (nextPlan.length) {
      const det = el('details', 'nl-pending-plan');
      det.appendChild(el('summary', '', `查看预览分镜顺序 (${nextPlan.length})`));
      const pl = el('div', 'nl-plist');
      nextPlan.forEach((it, i) => {
        const b = el('button', 'nl-pitem');
        b.type = 'button';
        const l = el('span', 'nl-grow', `${i + 1}. ${it.label || it.id}`);
        const r = el('span', 'nl-row');
        const badge = shotAudioBadge(it);
        if (badge) r.appendChild(el('span', badge.cls, badge.label));
        r.appendChild(el('span', 'nl-tm', `${fmt(it.start)}-${fmt(it.end)}`));
        b.append(l, r);
        b.addEventListener('click', () => host().jump && host().jump(it));
        pl.appendChild(b);
      });
      det.appendChild(pl);
      pendingBox.appendChild(det);
    }

    if (hasStaleShots()) {
      pendingBox.appendChild(el('div', 'nl-stale-tip', `核对提示：原第 ${rangeText(staleShotList())} 镜因来源撤回已失效，采用前请确认新方案已移除或修正受影响文稿。`));
    }
    const row = el('div', 'nl-row');
    const bApply = mkBtn('确认采用改动', 'nl-pri', () => run('apply', { token: p.token }));
    const bDiscard = mkBtn('放弃改动', 'nl-dan', () => run('discard', { token: p.token }));
    bApply.disabled = busy || cancelling;
    bDiscard.disabled = busy || cancelling;
    row.append(bApply, bDiscard, el('span', 'nl-tm', '确认前禁导出'));
    pendingBox.appendChild(row);
  }

  function renderStaleShots() {
    const list = staleShotList();
    staleBox.textContent = '';
    if (!list.length) {
      staleBox.classList.add('nl-hide');
      return;
    }
    staleBox.classList.remove('nl-hide');
    const plan = Array.isArray(cur?.plan) ? cur.plan : [];
    const hdRow = el('div', 'nl-stale-hd');
    hdRow.append(
      el('span', '', `来源撤回 · 第 ${rangeText(list)} 镜已失效`),
      el('span', 'nl-tag is-warn', '已阻止导出')
    );
    staleBox.appendChild(hdRow);
    const ul = el('ul', 'nl-stale-list');
    list.forEach((num) => {
      const shot = plan[num - 1];
      ul.appendChild(el('li', '', `第 ${num} 镜文稿：${shot?.label || '对应镜头与断言受来源撤回影响'}`));
    });
    staleBox.appendChild(ul);
    staleBox.appendChild(mkBtn('核对失效依据','',()=>host().showBrief?.(true)));
    staleBox.appendChild(el('div', 'nl-stale-tip', '请先核对构思中的来源与受影响文稿，再重新采用或预览为分镜，确认差异后方可导出。'));
  }

  function renderPlan() {
    const plan = Array.isArray(cur?.plan) ? cur.plan : [];
    const staleSet = new Set(staleShotList());
    const staleCnt = staleSet.size;
    if (staleCnt && !hasPending()) planBox.open = true;
    else if (hasPending() && window.innerWidth <= 900) planBox.open = false;
    planSum.textContent = hasPending()
      ? `原分镜顺序（已保留 · ${plan.length}${staleCnt ? ` · ${staleCnt} 镜失效` : ''}）`
      : `分镜顺序预览 (${plan.length}${staleCnt ? ` · ${staleCnt} 镜来源失效` : ''})`;
    planBox.classList.toggle('nl-hide', !plan.length);
    revBar.classList.toggle('nl-hide', !plan.length || hasPending());
    bUndo.classList.toggle('nl-hide', cur?.canUndo === false);
    bRedo.classList.toggle('nl-hide', cur?.canRedo === false);
    bLink.classList.toggle('nl-hide', !cur?.links?.length);
    const playback = isIdeaMode() && !staleCnt && cur.shotPlayback?.revision === cur.revision
      && cur.shotPlayback?.starts?.length === plan.length ? cur.shotPlayback : null;
    planList.textContent = '';
    if (!plan.length) { planList.appendChild(el('div', 'nl-tm', '暂无分镜方案')); return; }
    plan.forEach((it, i) => {
      const stale = staleSet.has(i + 1);
      const b = el('button', `nl-pitem${stale ? ' is-stale' : ''}`);
      b.type = 'button';
      const l = el('span', 'nl-grow', `${i + 1}. ${it.label || it.id}`);
      const r = el('span', 'nl-row');
      if (stale) r.appendChild(el('span', 'nl-tag is-warn', '来源失效'));
      const badge = shotAudioBadge(it);
      if (badge) r.appendChild(el('span', badge.cls, badge.label));
      const at = playback ? playback.starts[i] / 30 : it.start;
      const until = playback ? (playback.starts[i + 1] ?? playback.end) / 30 : it.end;
      const refs = Array.isArray(it.references) ? it.references : [];
      if (isIdeaMode() && !stale && refs.some(k => /^v\d+$/.test(k))) {
        r.appendChild(el('span', 'nl-tag', '版本引用'));
      }
      r.appendChild(el('span', 'nl-tm', playback ? `成片 ${fmt(at)}–${fmt(until)}`
        : isIdeaMode() ? `时长 ${fmt(until - at)}` : `${fmt(at)}-${fmt(until)}`));
      b.append(l, r);
      b.addEventListener('click', () => host().jump?.(playback ? {id:'v'+playback.film,start:at} : it));
      const citations = isIdeaMode() && !stale && Array.isArray(it.sources)
        ? [...new Set(refs.filter(k => /^b[0-9]{1,5}$/.test(k)))] : [];
      if (!citations.length) { planList.appendChild(b); return; }
      const row = el('div','nl-cited');
      row.appendChild(b);
      const sources = el('div','');
      sources.style.cssText='display:flex;max-width:35%;flex-wrap:wrap';
      for (const id of citations) {
        const n=Number(id.slice(1))+1;
        const link=mkBtn('依据 '+n,'nl-source',()=>host().jump?.({id}));
        link.setAttribute('aria-label','第'+(i+1)+'镜查看依据第'+n+'行');
        sources.appendChild(link);
      }
      row.appendChild(sources);
      planList.appendChild(row);
    });
  }

  function appendCover(box, turn) {
    const hash = turn.coverPreview?.sha;
    if (!cur?.id || !/^[a-f0-9]{64}$/.test(hash)) return;
    const img = el('img', 'nl-cover-preview');
    img.alt = '备选封面';
    img.style.cssText = 'display:block;width:100%;aspect-ratio:16/9;margin-top:8px';
    img.src = 'cover/' + encodeURIComponent(cur.id) + '/' + hash;
    box.appendChild(img);
  }

  function addVisualChoice(box,turn,round) {
    if(!Array.isArray(turn.visualOptions)||!turn.visualOptions.length||!cur.plan?.length||hasStaleShots())return;
    const continuous=new Set(cur.plan.filter(s=>s.scene&&!s.artCue).map(s=>s.chapter||1));
    const det=el('details','nl-pending-plan');
    det.appendChild(el('summary','','借用这个动作 · 只改画面'));
    const select=el('select','');
    select.style.cssText='width:100%;min-width:0;margin:8px 0;font:inherit';
    select.setAttribute('aria-label','R'+round+' 选择镜头');
    select.appendChild(new Option('选择一镜，原声和文稿保留',''));
    cur.plan.forEach((shot,i)=>{
      if(!continuous.has(shot.chapter||1))select.appendChild(new Option('第'+(i+1)+'镜 · '+shot.label,String(i+1)));
    });
    if(select.options.length===1)return;
    det.appendChild(select);
    const revision=cur.revision;
    const actions=el('div','nl-row');
    const hint=el('small','nl-tm','只预览，确认后生效');
    hint.setAttribute('role','status');
    for(const name of turn.visualOptions){
      const button=mkBtn(name,'nl-adopt-btn',()=>{
        if(!select.value){hint.textContent='请先选择镜头';select.focus();return;}
        if(isReplaying()||hasPending()||busy||cancelling)return;
        if(host().briefPending?.(cur.id)){hint.textContent='请先保存或还原构思';return;}
        run('chat',{text:'第'+select.value+'镜借用R'+round+'的'+name+'，声音不变',
          provider:'local',baseRevision:revision,refs:[],anchor:null,preview:true});
      });
      actions.appendChild(button);
    }
    det.append(actions,hint);
    box.appendChild(det);
  }

  function renderDialog(forceScroll) {
    const list = Array.isArray(cur?.dialog) ? cur.dialog : [];
    const expanded = new Set([...logEl.querySelectorAll('details[data-round][open]')].map(el => el.dataset.round));
    logEl.textContent = '';
    if (!list.length && !hasPending() && !cur?.plan?.length) {
      const idea = isIdeaMode();
      const intro = el('div', 'nl-empty');
      intro.append(el('strong', '', idea ? '想让谁改变看法？' : '哪一刻，你想多看一遍？'),
        el('p', '', idea ? '先写下你的观点，把依据和反例分行放进构思。' : '先看一段，按住说话，讲讲画面外发生的事。松开后可以改字再发。'),
        idea ? el('p','nl-example','点构思区的「拟三段大纲」，或直接在下方讨论。') :
          el('p', 'nl-example', '想试剪时，点 @ 选素材、改起止秒数，再说「只用这段」。'),
        el('small', '', idea ? '可随时调整论据与顺序。' : '先看改动，再决定是否采用。手记和录音不会自动入片。'));
      logEl.appendChild(intro);
    }
    const canAdoptPublic = isIdeaMode();
    list.forEach((d, idx) => {
      if (typeof d?.user === 'string' && d.user.length > 320) {
        const article = el('details', 'nl-msg nl-u');
        article.dataset.round = String(idx);
        article.open = !forceScroll && expanded.has(String(idx));
        article.append(el('summary', '', d.user.slice(0, 38).replace(/\s+/g, ' ') + '… · 全文 ' + d.user.length + ' 字'),
                       el('div', '', d.user));
        logEl.appendChild(article);
      } else if (d?.user) logEl.appendChild(el('div', 'nl-msg nl-u', d.user));
      if (d?.answer) {
        const box = el('div', 'nl-msg nl-a');
        box.appendChild(el('div', '', d.answer));
        appendCover(box, d);
        renderObservationList(box, d.observations, false);
        const meta = el('div', 'nl-turn-meta');
        const pub = isPublicTurn(d);
        meta.appendChild(el('span', `nl-tag${pub ? ' is-pub' : ''}`, engineSummary(d)));
        if (d.state === 'apply') meta.appendChild(el('span', 'nl-tag is-state', '已采用'));
        else if (d.state === 'discard') meta.appendChild(el('span', 'nl-tag is-warn', '已放弃'));
        if (d.revision) meta.appendChild(el('span', 'nl-tm', String(d.revision).slice(0, 6)));
        if (canAdoptPublic && pub && String(d.answer).trim()) {
          const bAdopt = mkBtn('预览为分镜', 'nl-adopt-btn', () => {
            if (isReplaying()) return;
            run('chat', { text: `采用R${idx + 1}为分镜`, refs: [], anchor: null, preview: true });
          });
          bAdopt.title = hasStaleShots()
            ? '原方案含来源失效镜头，采用前请核对构思与文稿'
            : '在本机按此轮公开讨论生成待确认分镜差异（不自动采用）';
          bAdopt.disabled = busy || cancelling || hasPending() || isReplaying();
          meta.appendChild(bAdopt);
        }
        const localDraft = d.engine?.model && !d.engine.provider && !d.engine.grounding?.fallback && d.plan?.length;
        if (canAdoptPublic && cur.plan?.length && (pub || localDraft) &&
            !cur.plan.some(s => s.origin === (pub ? d.requestId : 'local-R' + (idx + 1)))) {
          const add = mkBtn('追加为下一章', 'nl-adopt-btn', () => {
            if (!isReplaying()) run('chat', { text: `追加R${idx + 1}为下一章`, refs: [], anchor: null, preview: true });
          });
          add.disabled = busy || cancelling || hasPending() || isReplaying() || hasStaleShots();
          meta.appendChild(add);
        }
        if(canAdoptPublic)addVisualChoice(box,d,idx+1);
        const bRep = mkBtn(`回放 R${idx + 1}`, '', () => enterReplay(idx));
        meta.appendChild(bRep);
        box.appendChild(meta);
        logEl.appendChild(box);
      }
    });
    if (forceScroll || list.length !== lastLen) {
      if (!hasPending()) bodyWrap.scrollTop = bodyWrap.scrollHeight;
    }
    lastLen = list.length;
  }

  function renderVoiceDraft() {
    const vd = draft.voiceDraft;
    voiceDraftBox.textContent = '';
    retryVoice.classList.toggle('nl-hide', !draft.recording || Boolean(vd));
    if (!vd) {
      voiceDraftBox.classList.add('nl-hide');
      return;
    }
    voiceDraftBox.classList.remove('nl-hide');
    const hdRow = el('div', 'nl-vdraft-hd');
    hdRow.append(
      el('span', '', vd.failed ? '私密语音草稿 · 未识别到文字' : '私密语音草稿（仅本机理解，禁止转外接）'),
      el('span', 'nl-tm', draft.anchor ? `@ ${fmt(draft.anchor.at)}` : '')
    );
    voiceDraftBox.appendChild(hdRow);
    const src = safeAudio(vd.uri);
    if (src) {
      const au = el('audio');
      au.controls = true;
      au.preload = 'metadata';
      au.src = src;
      voiceDraftBox.appendChild(au);
    }
    if (vd.transcript) {
      voiceDraftBox.appendChild(el('div', 'nl-vdraft-txt', vd.transcript));
    }
    const row = el('div', 'nl-row');
    if (vd.transcript) {
      row.appendChild(mkBtn('填入编辑', 'nl-pri', () => {
        ta.value = (ta.value.trimEnd() + ' ' + vd.transcript).trim();
        draft.text = ta.value;
        draft.voiceDraft = null;
        draft.recording = null;
        renderVoiceDraft();
        ta.focus();
      }));
    }
    row.appendChild(mkBtn('重试识别', '', () => { if (vd.uri) decodeVoice(vd.uri); }));
    row.appendChild(mkBtn('弃用', 'nl-dan', () => {
      draft.voiceDraft = null;
      draft.recording = null;
      renderVoiceDraft();
    }));
    voiceDraftBox.appendChild(row);
  }

  function renderDisambig() {
    const dis = draft.disambig;
    disambigBox.textContent = '';
    if (!dis) {
      disambigBox.classList.add('nl-hide');
      return;
    }
    disambigBox.classList.remove('nl-hide');
    disambigBox.appendChild(el('div', 'nl-disambig-ttl', dis.prompt));
    const row = el('div', 'nl-row');
    dis.options.forEach((opt) => {
      row.appendChild(mkBtn(opt.label, opt.primary ? 'nl-pri' : '', () => {
        draft.disambig = null;
        renderDisambig();
        commitChat(dis.raw, opt.refs, opt.anchor);
      }));
    });
    row.appendChild(mkBtn('取消', '', () => { draft.disambig = null; renderDisambig(); }));
    disambigBox.appendChild(row);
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
      rm.addEventListener('click', () => { draft.picked.delete(id); draft.disambig = null; renderChips(); renderDisambig(); if (pickerOpen) renderPicker(); });
      pill.append(nm, mkNum('start', '起始秒'), el('span', '', '-'), mkNum('end', '结束秒'), rm);
      picksEl.appendChild(pill);
    });
  }

  function renderPicker() {
    const prevScroll = popList.scrollTop;
    const q = popSearch.value.trim().toLowerCase();
    const qMap = new Map((Array.isArray(cur?._queueItems) ? cur._queueItems : []).map((x) => [x.id, x]));
    const stMap = { queued: '排队', working: '准备中', short: '短预览', failed: '失败', cancelled: '已取消', offline: '离线' };
    const refs = (Array.isArray(cur?.refs) ? cur.refs : []).filter((r) => !q || `${r.label || ''} ${r.id || ''}`.toLowerCase().includes(q));
    (cur.plan || []).filter((shot) => !String(shot.id || '').startsWith('idea')).forEach((shot, i) => {
      const label = '第' + (i + 1) + '镜 · ' + (shot.label || shot.id);
      if (!q || label.toLowerCase().includes(q)) refs.push({ ...shot, label });
    });
    popList.textContent = '';
    if (!refs.length) { popList.appendChild(el('div', 'nl-tm', '无匹配素材')); return; }
    refs.forEach((r) => {
      const row = el('div', 'nl-ritem');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = draft.picked.has(r.id);
      const src = safePoster(r.poster);
      if (src) { const img = el('img'); img.src = src; img.alt = ''; row.appendChild(img); }
      const info = el('span', 'nl-grow', r.label || r.id);
      const qItem = qMap.get(r.id);
      const stTag = qItem && qItem.state && qItem.state !== 'ready' && stMap[qItem.state]
        ? el('span', 'nl-mute', stMap[qItem.state])
        : null;
      const tm = el('span', 'nl-tm', `${fmt(r.start)}-${fmt(r.end)}`);
      const jp = mkBtn('跳', '', (e) => { e.stopPropagation(); host().jump && host().jump(r); });
      const toggle = () => {
        if (draft.picked.has(r.id)) draft.picked.delete(r.id);
        else {
          draft.picked.set(r.id, { id: r.id, label: r.label || r.id, start: r.start, end: r.end });
          if (ta.value.endsWith('@')) {
            ta.value = ta.value.slice(0, -1);
            draft.text = ta.value;
          }
        }
        cb.checked = draft.picked.has(r.id);
        draft.disambig = null;
        renderChips();
        renderDisambig();
      };
      cb.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
      row.addEventListener('click', toggle);
      row.prepend(cb);
      if (stTag) row.append(info, stTag, tm, jp);
      else row.append(info, tm, jp);
      popList.appendChild(row);
    });
    popList.scrollTop = prevScroll;
  }

  function setPicker(open, focusSearch) {
    pickerOpen = open;
    pop.classList.toggle('nl-hide', !open);
    if (open) { placePicker(); renderPicker(); if (focusSearch) popSearch.focus(); }
  }

  function decodeVoice(uri) {
    draft.recording = uri;
    retryVoice.classList.remove('nl-hide');
    run('voice', { uri, anchor: draft.anchor }, (res) => {
      if (res?.transcript) {
        draft.voiceDraft = { uri, transcript: String(res.transcript), failed: false };
      } else {
        draft.voiceDraft = { uri, transcript: '', failed: true };
      }
      renderVoiceDraft();
    }, () => {
      draft.voiceDraft = { uri, transcript: '', failed: true };
      renderVoiceDraft();
    });
  }

  async function run(action, payload, onOk, onErr) {
    if (busy || cancelling || !host().request) return;
    const seq = ++reqSeq;
    busy = true;
    syncBusy();
    if (action === 'render') {
      taskBar.classList.add('nl-hide');
      bodyWrap.scrollTop = 0;
    }
    const labelMap = {
      render: '导出请求中…',
      voice: '识别语音中…',
      apply: '正在采用改动…',
      discard: '正在放弃改动…',
      relink: '正在重连外链…',
      unlink: '正在撤权并整理…',
      chat: '编导处理中…'
    };
    startElapsed(labelMap[action] || '处理中…');
    // The original POST stays open. Poll only its receipt, not the entire workspace.
    const projectId = cur?.id;
    let polling = false;
    const localChat = action === 'chat' && !payload?.provider && host().modelStatus;
    const monitor = (localChat || (action === 'render' && host().taskStatus)) ? setInterval(async () => {
      if (polling || seq !== reqSeq || document.hidden || !busy) return;
      polling = true;
      try {
        if (localChat) {
          const status = await host().modelStatus(projectId);
          if (seq !== reqSeq || !busy || cur?.id !== projectId) return;
          const labels = {boot:'本机导演启动中',wait:'等待本机显存',load:'正在加载本机模型，首次可能需要几分钟',
            context:'正在准备本轮上下文',inference:'本机导演正在构思',repair:'正在复核依据',fallback:'正在整理依据不足的提示'};
          if (status?.phase === 'narration' && Number.isInteger(status.done) && Number.isInteger(status.total)) {
            runLabel = status.stopping ? '正在结束本批试读' : '本机试读 · 已完成 ' + status.done + ' / ' + status.total + ' 句';
          }
          if (Object.hasOwn(labels,status?.phase)) runLabel = labels[status.phase];
          if (status?.phase === 'load' && Number.isInteger(status.loadPercent) && status.loadPercent >= 0 && status.loadPercent <= 100) {
            runLabel = status.loadPercent === 100 ? '正在完成模型初始化' : '本机模型加载 ' + status.loadPercent + '%';
          }
          return;
        }
        const task = await host().taskStatus(projectId);
        if (seq !== reqSeq || !busy || cur?.id !== projectId || task.state !== 'running') return;
        if (cur.task?.phase !== task.phase || cur.task?.message !== task.message || !isTaskRunning()) {
          cur.task = task;
          if (elapsedTimer) { clearInterval(elapsedTimer); elapsedTimer = null; }
          setStatus('', false);
          renderTask();
          syncBusy();
        }
      } catch { /* The owning POST remains authoritative. */ }
      finally { polling = false; }
    }, 1200) : null;
    try {
      let res, retrySnapshot;
      const providerAtSend = activeProvider;
      for (;;) {
        try {
          res = await host().request(action, retrySnapshot ? {...payload, retrySnapshot} : payload);
          break;
        } catch (err) {
          if (!localChat || !err?.retrySnapshot || seq !== reqSeq || cur?.id !== projectId ||
              (retrySnapshot && retrySnapshot !== err.retrySnapshot)) throw err;
          retrySnapshot = err.retrySnapshot;
          runLabel = '正在等待显存，将继续已发送的请求。编辑框里的新内容不会一同发送。';
          setStatus(runLabel, true);
          await new Promise(resolve => setTimeout(resolve, 10000));
          if (seq !== reqSeq || cur?.id !== projectId) return;
          if (activeProvider !== providerAtSend || isReplaying()) {
            throw new Error('导演或回放状态已切换，已停止等待。');
          }
        }
      }
      if (seq !== reqSeq) return;
      if (elapsedTimer) { clearInterval(elapsedTimer); elapsedTimer = null; }
      busy = false;
      syncBusy();
      setStatus(res?.cancelled ? '' : (res?.message || ''), false);
      if (res?.cancelled && ['emotion','direct-take'].includes(action))refInfo.textContent='已取消，原方案未变。';
      if (!res?.cancelled && onOk) onOk(res);
    } catch (err) {
      if (seq !== reqSeq) return;
      if (elapsedTimer) { clearInterval(elapsedTimer); elapsedTimer = null; }
      busy = false;
      syncBusy();
      setStatus(err?.message || '操作失败', false);
      if (onErr) onErr(err);
      if (action === 'render' && host().refresh) host().refresh().catch(() => {});
    } finally {
      if (monitor) clearInterval(monitor);
      if (seq === reqSeq) syncTaskPolling();
    }
  }

  function toRefPayload(list) {
    return list.map((p) => {
      const o = { id: p.id };
      if (p.start !== '' && p.start != null && Number.isFinite(+p.start)) o.start = +p.start;
      if (p.end !== '' && p.end != null && Number.isFinite(+p.end)) o.end = +p.end;
      return o;
    });
  }

  function buildDisambiguation(raw, text) {
    if (!DEICTIC_RE.test(text)) return null;
    const picked = [...draft.picked.values()];
    const anc = draft.anchor;
    if (picked.length > 1) {
      const options = [];
      if (anc) options.push({ label: `起说位置 · ${labelForId(anc.id)}`, refs: [{ id: anc.id, start: anc.at }], anchor: anc });
      picked.forEach((p) => options.push({ label: `仅改 @${p.label}`, refs: toRefPayload([p]), anchor: null }));
      options.push({ label: `全部已选 (${picked.length}项)`, refs: toRefPayload(picked), anchor: anc, primary: true });
      return { raw, prompt: '你提到了模糊指代且同时引用了多项，请先确认要改哪一处：', options };
    }
    if (picked.length === 1 && anc && picked[0].id !== anc.id) {
      return {
        raw,
        prompt: '起说位置与 @ 引用指向不同镜头，请先确认目标：',
        options: [
          { label: `按 @${picked[0].label}`, refs: toRefPayload(picked), anchor: null, primary: true },
          { label: `按起说位置 · ${labelForId(anc.id)} @ ${fmt(anc.at)}`, refs: [{ id: anc.id, start: anc.at }], anchor: anc },
          { label: '两者都带上', refs: toRefPayload(picked), anchor: anc }
        ]
      };
    }
    return null;
  }

  function commitChat(raw, refs, anchor) {
    if (isReplaying()) return;
    const draftSnapshot=JSON.stringify([[...draft.picked],draft.anchor]);
    const text = raw.trim();
    const payload = { text: text.replace(/^@+/, '').trim() || '播放', refs, anchor, preview: true, requestId: makeReqId() };
    if (/镜配音用|撤回本版配音安排/.test(payload.text) || /^预览第.*重配/.test(payload.text) || ['预览本次试配','预览已授权试配'].includes(payload.text)) payload.baseRevision = cur.revision;
    setPicker(false);
    run('chat', payload, () => {
      if (ta.value !== raw || draftSnapshot !== JSON.stringify([[...draft.picked],draft.anchor])) return;
      ta.value = ''; draft.text = '';
      draft.picked.clear();
      draft.anchor = null;
      draft.disambig = null;
      renderChips();
      renderAnchor();
      renderDisambig();
    });
  }

  function sendPublicChat(isRetry) {
    if (isReplaying() || activeProvider === 'local') return;
    if (activeProvider === 'codex' && !isCodexReady()) {
      publicErrMsg = 'Codex 尚未连接，不会使用其他模型代答。';
      renderProviderUI();
      return;
    }
    const pubText = pubTa.value.trim();
    const scopeErr = validatePublicText(pubText);
    if (!pubText || !pubChk.checked || scopeErr) {
      publicErrMsg = scopeErr || (!pubChk.checked ? '请先勾选确认本次仅发送公开文本。' : '');
      renderProviderUI();
      return;
    }
    if (!isRetry || !publicReqId) publicReqId = makeReqId();
    publicErrMsg = '';
    renderProviderUI();
    const histIds = selectedPublicHistoryIds();
    const payload = {
      provider: activeProvider,
      publicPrompt: pubText,
      approvedPublic: true,
      text: pubText,
      refs: [],
      anchor: null,
      preview: true,
      requestId: publicReqId
    };
    if (histIds.length) payload.publicHistoryIds = histIds;
    run('chat', payload, () => {
      pubTa.value = '';
      pubChk.checked = false;
      publicHistEnabled = false;
      publicHistSelected.clear();
      publicReqId = '';
      publicErrMsg = '';
      renderProviderUI();
    }, (err) => {
      publicErrMsg = err?.message || '外接导演未返回结果，已保留当前公开草稿，未切换模型。';
      renderProviderUI();
    });
  }

  function sendChat(bypassDisambig) {
    if (isReplaying() || activeProvider !== 'local') return;
    const raw = ta.value, text = raw.trim();
    if (!text && !draft.picked.size) return;
    freezeAnchor(false);
    if (!bypassDisambig) {
      const dis = buildDisambiguation(raw, text);
      if (dis) {
        draft.disambig = dis;
        renderDisambig();
        return;
      }
    }
    commitChat(raw, toRefPayload([...draft.picked.values()]), draft.anchor);
  }

  function stopTracks() { if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; } }
  function abortRec() {
    wantRec = false; tapRecMode = false; recAbort = true;
    if (rec && rec.state !== 'inactive') rec.stop();
    stopTracks(); rec = null;
    bVoice.classList.remove('nl-rec'); bVoice.textContent = '按住说话';
    bTapVoice.classList.remove('nl-rec'); bTapVoice.textContent = '点按录音';
  }

  async function handleCancel() {
    const wasBusy = busy;
    const wasRunning = isTaskRunning();
    reqSeq++;
    abortRec();
    if (elapsedTimer) { clearInterval(elapsedTimer); elapsedTimer = null; }
    busy = false;
    if (!wasBusy && !wasRunning) {
      syncBusy();
      setStatus('已中断', false);
      return;
    }
    if (!host().request) {
      syncBusy();
      setStatus('已中断', false);
      return;
    }
    cancelling = true;
    syncBusy();
    renderTask();
    setStatus('正在中断并刷新任务状态…', false);
    try {
      const r = await host().request('cancel', {});
      if (host().refresh) {
        try { await host().refresh(); } catch {}
      }
      cancelling = false;
      syncBusy();
      renderTask();
      setStatus(r?.message || (isTaskRunning() ? '已发中断请求，后台仍在释放，请稍候刷新。' : '已中断'), false);
    } catch {
      cancelling = false;
      syncBusy();
      renderTask();
      setStatus('未确认中断，请刷新检查任务。', false);
    }
  }

  async function startRec(e, isTap) {
    if (busy || cancelling || wantRec) return;
    if (e) {
      e.preventDefault();
      bVoice.setPointerCapture?.(e.pointerId);
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setStatus('当前浏览器不支持录音', false); return; }
    tapRecMode = Boolean(isTap);
    wantRec = true; recAbort = false; recChunks = [];
    freezeAnchor(true); host().quiet?.();
    if (tapRecMode) {
      bTapVoice.classList.add('nl-rec'); bTapVoice.textContent = '结束录音';
      setStatus('录音中 · 再点「结束录音」停止', true);
    } else {
      bVoice.classList.add('nl-rec'); bVoice.textContent = '松开结束';
      setStatus('录音中…', true);
    }
    try {
      const owner = cur.id;
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!wantRec || recAbort) { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s; rec = new MediaRecorder(s);
      rec.ondataavailable = (ev) => { if (ev.data?.size) recChunks.push(ev.data); };
      rec.onstop = () => {
        stopTracks();
        bVoice.classList.remove('nl-rec'); bVoice.textContent = '按住说话';
        bTapVoice.classList.remove('nl-rec'); bTapVoice.textContent = '点按录音';
        const blob = !recAbort && recChunks.length ? new Blob(recChunks, { type: rec?.mimeType || 'audio/webm' }) : null;
        rec = null; recChunks = [];
        if (!blob || !cur) { if (!busy) setStatus('', false); return; }
        const fr = new FileReader();
        fr.onload = () => cur?.id === owner && decodeVoice(String(fr.result));
        fr.readAsDataURL(blob);
      };
      rec.start();
    } catch { abortRec(); setStatus('无法访问麦克风', false); }
  }

  function stopRec() {
    if (!wantRec) return;
    wantRec = false;
    tapRecMode = false;
    if (rec && rec.state !== 'inactive') rec.stop();
    else {
      stopTracks();
      bVoice.classList.remove('nl-rec'); bVoice.textContent = '按住说话';
      bTapVoice.classList.remove('nl-rec'); bTapVoice.textContent = '点按录音';
      if (!busy) setStatus('', false);
    }
  }

  linksBox.addEventListener('toggle', () => { linksBox.dataset.userToggled = '1'; });
  tab.addEventListener('click', () => {
    collapsed = false; userCollapsed = false;
    if (window.innerWidth <= 900) {
      userOpenedNarrow = true;
      tall = isIdeaMode() && !document.getElementById('panelBrief')?.hidden;
    }
    syncOpen();
    const frame = document.getElementById('reviewFrame');
    const stage = frame?.contentDocument?.getElementById('stage');
    if (window.innerWidth <= 900 && stage && frame.offsetHeight) {
      const bottom = frame.getBoundingClientRect().top + stage.getBoundingClientRect().bottom;
      window.scrollBy(0, Math.max(0, bottom - panel.getBoundingClientRect().top + 12));
    }
  });
  window.addEventListener('resize', () => {
    placePicker();
    if (!cur) return;
    if (window.innerWidth <= 900) {
      if (!collapsed && !userOpenedNarrow) {
        collapsed = true;
        syncOpen();
      }
    } else {
      userOpenedNarrow = false;
      if (collapsed && !userCollapsed) {
        collapsed = false;
        syncOpen();
      }
    }
  });
  popSearch.addEventListener('input', renderPicker);
  bVoice.addEventListener('pointerdown', (e) => startRec(e, false));
  bVoice.addEventListener('pointerup', () => { if (!tapRecMode) stopRec(); });
  bVoice.addEventListener('pointercancel', () => { if (!tapRecMode) stopRec(); });

  ta.addEventListener('input', () => {
    draft.text = ta.value;
    draft.disambig = null;
    renderDisambig();
    if (ta.value.trim() && !draft.anchor) freezeAnchor(false);
    const pos = ta.selectionStart || 0;
    if (pos > 0 && ta.value[pos - 1] === '@') { popSearch.value = ''; setPicker(true, true); }
  });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pickerOpen) setPicker(false);
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); sendChat(false); }
  });
  pubTa.addEventListener('input', () => {
    publicReqId = '';
    publicErrMsg = '';
    renderProviderUI();
  });
  pubTa.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); sendPublicChat(false); }
  });
  pubChk.addEventListener('change', () => {
    publicErrMsg = '';
    renderProviderUI();
  });
  document.addEventListener('click', (e) => { if (pickerOpen && !foot.contains(e.target) && !pop.contains(e.target)) setPicker(false); });
  document.addEventListener('keydown', (e) => {
    if (!isReplaying()) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === 'Escape') { e.preventDefault(); enterReplay(null); return; }
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    const list = cur?.dialog || [];
    for (let i = replayIdx + step; i >= 0 && i < list.length; i += step) {
      if (replayFilter === 'public' && !isPublicTurn(list[i])) continue;
      enterReplay(i);
      break;
    }
  });

  window.dirHide=()=>bFold.click();
  window.dirResume = step => {
    if (!cur) return;
    if (collapsed) tab.click();
    const target = {pending:pendingBox, task:taskBar, links:linksBox}[step];
    if (!target) return;
    if (target===linksBox) linksBox.open=true;
    target.tabIndex=-1;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'nearest'});
  };
  window.dirRepair = (id,revision,shot,line,expectedSource) => {
    if (cur?.id!==id || cur.revision!==revision || busy || cancelling || isTaskRunning() ||
        isReplaying() || hasPending() || host().briefPending?.(id) || !line || !staleShotList().includes(shot)) return;
    if (collapsed) tab.click();
    run('chat',{text:'第'+shot+'镜引用第'+line+'条依据',provider:'local',baseRevision:revision,
      expectedSource,refs:[],anchor:null,preview:true,requestId:makeReqId()},()=>window.dirResume('pending'));
  };
  window.dirOutline = () => {
    if (!isIdeaMode() || busy || cancelling || isReplaying() || hasPending() || cur.plan?.length) return;
    if (collapsed) tab.click();
    if (activeProvider!=='local') return setStatus('请切换到本机导演起稿。未发送任何内容。',false);
    if (host().briefPending?.(cur.id) || !cur.brief?.trim()) {
      setStatus('请先填写并保存构思。',false);
      return host().showBrief?.();
    }
    if (ta.value.trim() || draft.picked.size || draft.anchor || wantRec) {
      ta.focus();
      return setStatus('已保留当前草稿与引用，请先处理后再起稿。',false);
    }
    commitChat('拟三段大纲。根据已保存的构思，用三行分别写出开场、反例和回扣。每行不超过48字，不编造事实。',[],null);
  };
  window.dirRecording = () => wantRec;
  window.dirUIRefs = function (projectId, refs, queueSnapshot) {
    if (!cur || cur.id !== projectId) return;
    if (Array.isArray(refs)) cur.refs = refs;
    if (queueSnapshot && Array.isArray(queueSnapshot.items)) cur._queueItems = queueSnapshot.items;
    renderAnchor();
    if (Array.isArray(cur.dialog) && cur.dialog.some((d) => Array.isArray(d?.observations) && d.observations.length)) {
      renderDialog(false);
      if (isReplaying()) renderReplay();
    }
    if (pickerOpen) renderPicker();
  };
  window.dirUI = function (project) {
    if (!project) {
      if (cur?.id != null) drafts.set(cur.id, draft);
      reqSeq++; busy = false; cancelling = false; prevTaskState = 'idle'; replayIdx = null; replayFilter = 'all';
      activeProvider = 'local'; resetPublicComposer();
      stopTimers(); abortRec();
      cur = null; setPicker(false); setStatus('', false); syncOpen(); return;
    }
    const firstOpen = !cur;
    const switched = !cur || cur.id !== project.id;
    if (switched) {
      if (cur?.id != null) {
        drafts.set(cur.id, draft);
        reqSeq++;
        busy = cancelling = false;
        stopTimers();
        abortRec();
        setStatus('', false);
      }
      draft = drafts.get(project.id) || newDraft();
      ta.value = draft.text; lastLen = -1; setPicker(false);
      dismissedDoneMsg = '';
      prevTaskState = project.task?.state || 'idle';
      clearTaskPhaseTimer();
      replayIdx = null;
      replayFilter = 'all';
      activeProvider = 'local';
      resetPublicComposer();
      delete linksBox.dataset.userToggled;
    }
    if (window.innerWidth <= 900 && !userOpenedNarrow && !collapsed) {
      collapsed = true;
    } else if (firstOpen && window.innerWidth > 900 && !userCollapsed) {
      collapsed = false;
    }
    if (cur?.id !== project.id) {
      suggestions.open = false;
      planBox.open = false;
      refsPanel.open = false;
      takePanel.open = false;
      refInfo.textContent = '选择本机录音交接单，核对可参考的情绪。';
    }
    refsPanel.hidden = project.mode !== 'knowledge' && project.mode !== '知识';
    cur = project;
    const idea = isIdeaMode();
    ta.placeholder = idea
      ? '输入本机构思指令或 @ 引用论据，如「第1节改为…」…'
      : '输入本机指令，点 @ 选素材后可说「只用2到7秒、12到18秒」…';
    const hasVoice = Boolean(project.plan?.some(s => s.speech || s.narrationImport || s.mute === false));
    const sugLabels = idea
      ? [
          '拟三段大纲', '找画法', '检查长片', '从反例切入', '用一句话开场', '重写结尾',
          ...(hasVoice ? ['预览本次试配', '去掉本机旁白'] : (project.plan?.length ? ['加入本机旁白', '预览本次试配'] : ['加入本机旁白']))
        ]
      : ['找画面变化', '找画面文字', '找人物入镜', '试剪', '作为开头', '去掉原声', '剪短一秒'];
    [...sugRow.children].forEach((c, i) => {
      const txt = sugLabels[i];
      c.classList.toggle('nl-hide', !txt);
      if (txt) c.textContent = txt;
    });
    modeEl.textContent = project.mode || '';
    modeEl.classList.toggle('nl-hide', !project.mode);
    renderLinks();
    renderTask();
    renderStaleShots();
    renderPlan();
    renderPending();
    renderDialog(switched);
    renderReplay();
    renderVoiceDraft();
    renderDisambig();
    renderChips();
    renderAnchor();
    if (pickerOpen) renderPicker();
    syncBusy();
    syncOpen();
  };
})();
