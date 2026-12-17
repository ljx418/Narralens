"""Build chapter review notes from a verified candidate. No Host calls or media writes."""
from pathlib import Path
from html import escape
import hashlib, json, sys

ROOT = Path(__file__).resolve().parents[3]
INPUT = ROOT/'docs/execution/chat-to-video-v1/inputs/china-us-2040'
QUESTIONS = [
    '制造业份额能说明谁会领先吗？', '交付更多，能否持续维修和补充？',
    '人口变少，总工时和产出就一定下降吗？', '效率提高，家庭为什么未必觉得轻松？',
    '历史类比能否解释今天的纠错能力？', '哪些冲击会打断追赶，如何辨别条件和预测？']
TYPES = ['份额比较','交付与技术对照','维护链条','工时分解','四国结构对照','抚养比对照','生产率情景',
         '收入传导','长期支出拆解','历史路径对照','资源退出机制','反馈与拨款','冲击情景','风险传导']


def read(path):
    return json.loads(path.read_text(encoding='utf8'))


def tc(frame):
    return f'{frame//1800:02}:{frame//30%60:02}:{frame%30:02}'


def require(ok, name):
    if not ok:
        raise ValueError(name)


def build(dest):
    require(not (dest/'SHA256SUMS').exists(), '已冻结')
    film = dest/'OpenFilm'
    plan = read(film/'draft-plan.json')
    table = read(dest/'comparison.json')
    digest = table['digest']
    reveal = read(dest/'reveals.json')
    require(digest == reveal['digest'] == read(dest/'changes.json')['candidate'], '候选摘要')
    board = plan['storyboard']
    rights = {r['asset_id']:r for r in read(film/'rights.json')['assets']}
    seek = {r['scene']:r['html_sha'] for r in read(dest/'seek-check.json')}
    figs = {r['host_shot']:r for r in reveal['figure_records']}
    require(len(figs)==len(seek)==14 and plan['fps']=={'den':1,'num':30}, '图解与帧率')
    notes = read(ROOT/'docs/process/project-plan.json')['chapter_review']
    bounds = [0,*table['transitions'],table['frame_count']]
    scripts = [read(INPUT/f'chapter-{i:02}-script.json') for i in range(1,7)]
    require([dict(paragraph_id=p['paragraph_id'],text=p['text']) for s in scripts
             for p in s['paragraphs']]==plan['script']['paragraphs'], '原稿与试排不一致')
    cues = board['subtitle_cues']
    layout = read(dest/'layout.json')
    require(len(layout)==len(cues)==454 and all(x['i']==i and x['lines']==1 and not x['overflow']
            and '\n' not in cues[i]['text'] for i,x in enumerate(layout)), '单行布局')
    group = {}
    start = 0
    seen = set()
    for shot,row in zip(board['shots'],table['timeline'],strict=True):
        sid = shot['shot_id']
        asset = rights[shot['asset_id']]
        require(row['shot']==sid and row['asset']==asset['asset_id'] and row['new']==tc(start),sid)
        end = start+shot['duration_frames']
        text = f"<details><summary>{row['old']} → {tc(start)}　{escape(sid)}　至 {tc(end)}</summary>"
        text += f"<p>素材来源与许可　{escape(asset['license']['label'])}</p><code>素材 SHA256　{asset['sha256']}</code>"
        if sid in figs:
            r = figs[sid]
            require((r['frames']['start'],r['frames']['end'])==(start,end),sid)
            path = film/'scenes'/r['html']['file']
            require(path.resolve().parent==(film/'scenes').resolve(),sid)
            h = hashlib.sha256(path.read_bytes()).hexdigest()
            require(h==seek[r['scene_id']],sid)
            seen.add(sid)
            text += f"<h4>{TYPES[r['index']]} · {escape(r['source']['tag'])}</h4>"
            text += ' → '.join(escape(step['tc']+' '+step['group']) for step in r['reveal'])
            text += f"<p>末态停留 {r['final_hold']['frames']/30:.2f} 秒</p><code>场景 SHA256　{h}</code>"
        group.setdefault(shot['paragraph_id'],[]).append(text+'</details>')
        start = end
    require(start==39095 and seen==set(figs) and len(group)==43, '全片结构')
    body = ''
    total = 0
    for i,(script,(title,anchor,focus,visual)) in enumerate(zip(scripts,notes,strict=True)):
        a,b = bounds[i:i+2]
        local = [x for x in cues if a<=x['start_frame']<b]
        require(local and all(x['end_frame']<=b for x in local),title)
        total += len(local)
        body += f'<section id="c{i+1}"><small>{tc(a)} — {tc(b)}　·　{len(local)} 条单行字幕</small><h2>{i+1}　{escape(title)}</h2>'
        body += f'<h3>{QUESTIONS[i]}</h3><p>{escape(focus+visual)}</p><p>反馈定位　{escape(anchor)}　·　请记录画面与说法不符的镜头编号。</p>'
        units = {u['utterance_id']:u for u in script['utterances']}
        sources = {s['id']:s for s in script['sources']}
        if not sources:
            body += '<strong>本章以分析和假设为主，文稿未绑定外部事实来源。</strong>'
        for para in script['paragraphs']:
            pid = para['paragraph_id']
            rows = [units[k] for k in para['utterance_ids']]
            require(''.join(u['text'] for u in rows)==para['text'],pid)
            body += f"<h3>{escape(pid)}</h3><p>{escape(para['text'])}</p>"
            for shot in script['shots']:
                if set(shot['utterance_ids']).intersection(para['utterance_ids']):
                    body += '<p>原分镜意图　'+escape(shot['visual']+' · '+shot['purpose'])+'</p>'
            body += '<details><summary>逐句主张、来源和预期读法</summary>'
            for u in rows:
                v = u['voice_intent']
                refs = [sources[k] for k in u['source_ids']]
                body += '<p>'+escape(u['text'])+'</p><small>'+escape(' · '.join([u['claim_type'],*u['material_ids'],v['tone'],v['pause_after'],v['pronunciation_notes']]))+'</small>'
                for ref in refs:
                    body += '<pre>'+escape(json.dumps(ref,ensure_ascii=False,indent=2))+'</pre>'
            body += '</details>'+''.join(group[pid])
        body += '</section>'
    require(total==454, '字幕总数')
    page = """<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>六章核对 · Narralens</title><style>body{max-width:860px;margin:auto;padding:4vw;background:#111b25;color:#f1ede3;font:17px/1.7 system-ui;overflow-wrap:anywhere}
a,summary,h3{color:#80dfcf}summary{cursor:pointer}small,code{color:#bdcbd7}section{border-top:1px solid #456;margin:32px 0;padding-top:24px}
details{padding:10px;background:#1d2a37;margin:5px 0}pre{white-space:pre-wrap}strong{color:#fdc281}</style>
<a href="六章审片.html">返回审片</a><h1>六章用镜与旁白核对</h1>
<p>本地非商业试排。时间码为分、秒、帧，每秒 30 帧，出点不含末帧。展开镜头查看旧、新入点和所用素材。原分镜是表达意图，实拍为示意，不能证明事件发生。</p>
<p>旧声试排。预期读法未重新录制，单行布局检查未测语音同步。来源沿用原稿，未逐项重查。摘要对应素材与场景源，成片画面另验。</p>"""
    page += '<code>'+escape(digest)+'</code><p>'+ '　'.join(f'<a href="#c{i+1}">{escape(row[0])}</a>' for i,row in enumerate(notes))+'</p>'
    require(not (dest/'SHA256SUMS').exists(), '已冻结')
    (dest/'章节核对.html').write_text(page+body+'</html>',encoding='utf8')
    print(len(group),len(board['shots']),len(seen),total)


if __name__=='__main__':
    build(Path(sys.argv[1]))
