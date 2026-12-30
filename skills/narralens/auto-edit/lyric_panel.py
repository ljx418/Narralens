"""Offline listening panel for phrase-level singing comparisons."""
import csv
import json
from pathlib import Path


def panel(tracks):
    tables = {}
    keys = {}
    for track, path in tracks.items():
        key = str(len(tables))
        with Path(path).open(encoding="utf-8-sig", newline="") as f:
            rows = [[float(r["起秒"]), float(r["止秒"]), r["词稿"]] for r in csv.DictReader(f)]
        end = 0
        for start, stop, line in rows:
            if not (end <= start <= stop and line.strip()):
                raise ValueError(f"Invalid lyric timing for {track}")
            end = stop
        if not rows:
            raise ValueError(f"Empty lyrics for {track}")
        keys[track] = next((k for k, v in tables.items() if v == rows), key)
        tables[keys[track]] = rows
    data = json.dumps([keys, tables], ensure_ascii=False).replace("<", r"\u003c")
    return _PANEL.replace("__TABLES__", data)


_PANEL = """
<style>
#lyrics{position:relative;height:clamp(148px,36vh,345px);overflow:auto;background:white;
border-radius:16px;margin:10px 0;overscroll-behavior:contain}
#lyrics button{display:block;width:100%;padding:12px 6px;border:0;color:#796c63;
font:500 17px/1.5 system-ui;background:transparent}
#lyrics button:hover{background:#fff7ea}
#lyrics button[aria-current]{color:#94380c;background:#ffecd2;font-weight:750}
#lyrics:before,#lyrics:after{content:'';display:block;height:45%}
#lyricBar{display:flex;justify-content:space-between;align-items:center;font-size:14px}
</style>
<div id="lyricBar"><span id="phraseState"></span><button id="blind">盲听</button></div>
<div id="lyrics" aria-label="随唱歌词"></div>
<script>
(()=>{
 const [keys,tables]=__TABLES__, audio=document.querySelector('#a'), tracks=document.querySelector('#v'),
 box=document.querySelector('#lyrics'), info=document.querySelector('#phraseState'), toggle=document.querySelector('#blind');
 let lines=[], active=-1;
 function update(force=false){
   const t=audio.currentTime, i=lines.findIndex(([s,e])=>s<=t && t<e);
   if(!force && active===i)return;
   box.children[active]?.removeAttribute('aria-current');
   active=i;
   info.textContent=box.hidden?'盲听中':!lines.length?'暂无本版时码':i>=0?
     '第 '+(i+1)+' / '+lines.length+' 句 · 点击歌词跳转':t<lines[0][0]?'前奏 · 点击歌词跳转':t>=lines.at(-1)[1]?'尾奏':'间奏';
   if(box.hidden || !lines.length)return;
   if(i>=0)box.children[i].setAttribute('aria-current','true');
   const next=lines.findIndex(([s])=>s>t);
   const el=box.children[i>=0?i:next<0?lines.length-1:next];
   box.scrollTop=el.offsetTop+(el.offsetHeight-box.clientHeight)/2;
 }
 function bind(){
   lines=tables[keys[tracks.value]]||[];
   box.replaceChildren(...lines.map(([s,e,text])=>{
     const line=document.createElement('button');
     line.textContent=s===e?text+" · 时码未确认":text;line.disabled=s===e;
     line.onclick=()=>{audio.currentTime=s;audio.play()};
     return line;
   }));
   update(true);
 }
 toggle.onclick=()=>{box.hidden=!box.hidden;toggle.textContent=box.hidden?'显示歌词':'盲听';update(true)};
 tracks.addEventListener('change',bind);
 audio.addEventListener('timeupdate',()=>update());
 for(const event of ['seeked','play','loadedmetadata'])audio.addEventListener(event,()=>update(true));
 window.addEventListener('resize',()=>update(true));
 bind();
})();
</script>
"""
