"""MAIN: attach local candidate evidence to current scope without adopting historical results."""
from pathlib import Path
import hashlib
import json
import sys

BASE = Path(__file__).resolve().parents[1]/'nl-014-consolidated-acceptance'
INTAKE = 'd0e9f6065a9bde157bebd941613785759067d6407c3cbaf588c2f271dbe1a37f'
EARLY = '81b34f858bece3d73a48e7a8dbdcd6c325ff235711de3eba7605d886872ce1cb'
VERSIONS = {
    '50240f975363ced9436065b341cf34358e5a7ea94e6570fdf26414cee69440f8':
        dict(swaps=44, low=2693, linked=29, used=25, frames=5527),
    'e9c12fef482ea17badc7eb3c668402b94eb2d6bcb88f6f4c93f06f03054e7d70':
        dict(swaps=57, low=2085, linked=29, used=23, frames=5495),
}


def require(check, label):
    if not check:
        raise ValueError(label)


def load(path):
    return json.loads(path.read_text(encoding='utf8'))


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def scope(package):
    intake = BASE/'REQUIREMENT_INTAKE.json'
    early = BASE/'EVIDENCE_RECONCILIATION_EARLY.json'
    require((digest(intake),digest(early))==(INTAKE,EARLY),'清单已变，请复核版本范围')
    current, previous = load(intake), load(early)
    old = {r['id']:r for k in ('individual_requirements','original_p1') for r in previous[k]}
    rows = current['individual_requirements'] + [dict(r,id=f'P1-{i:02}',release=None)
                                                for i,r in enumerate(current['original_p1'],1)]
    require(len(old)==len(rows)==46 and {r['id'] for r in rows}==set(old),'项目范围')
    changed = {r['id'] for r in rows if r['release'] and old[r['id']]['release']!=r['release']}
    require(changed=={'P0-05','P0-10','NFR-06'},'版本差异')
    require(all(r['scope']==old[r['id']]['scope'] for r in rows),'需求文本变化')
    plan = load(package/'OpenFilm/draft-plan.json')
    key = hashlib.sha256(json.dumps(plan,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
    cut = load(package/'comparison.json')
    reveals = load(package/'reveals.json')
    swaps = load(package/'changes.json')
    require(key in VERSIONS,'未知计划摘要')
    spec=VERSIONS[key]
    require(key==cut['digest']==reveals['digest']==swaps['candidate'],'候选摘要漂移')
    shots = plan['storyboard']['shots']
    require(len(shots)==len(cut['timeline'])==126 and len(swaps['swaps'])==spec['swaps'],'镜头数')
    require(sum(s['duration_frames'] for s in shots)==cut['frame_count']==39095,'时长')
    for i,(s,t) in enumerate(zip(shots,cut['timeline']),1):
        donor = swaps['swaps'].get(str(i),i)
        require(t['old']==t['new'] and t['asset']==s['asset_id'] and t['shot']==s['shot_id']
                and t['from_shot']==shots[donor-1]['shot_id'],s['shot_id'])
    log = [json.loads(x) for x in (package/'undo.jsonl').read_text().splitlines()]
    require([r['action'] for r in log]==['edit','reopen','undo','verify'],'撤销序列')
    edit = log[0]['plan']
    require(edit!=key and all(r['source']==key and r['plan']==(edit if i<2 else key)
            and r['changed']==(['003.html'] if i<2 else []) for i,r in enumerate(log)),'撤销范围')
    seek = load(package/'seek-check.json')
    require(len(seek)==len(reveals['figure_records'])==14 and sum(len(x['frames']) for x in seek)==262,'跳转数')
    for x,r in zip(seek,reveals['figure_records']):
        file = package/'OpenFilm/scenes'/r['html']['file']
        require(file.resolve().parent==(package/'OpenFilm/scenes').resolve() and digest(file)==x['html_sha']
                and x['scene']==r['scene_id'] and not x['seek_delta'],x['scene'])
    layout = load(package/'layout.json')
    require(len(layout)==len(plan['storyboard']['subtitle_cues'])==454 and all(
            x['lines']==1 and not x['overflow'] for x in layout),'字幕布局')
    require(sum(u['length'] for u in cut['usage'] if u['height']<1080)==spec['low'],'低清帧数')
    notices = load(package/'notices.json')
    require((notices['linked'],notices['used'],notices['frames'])==(spec['linked'],spec['used'],spec['frames']),'裁切提示')
    delta = {
        'P0-02': ('原声稿逐段对应分镜，补录稿待实读。',['章节核对.html','六章对照.md']),
        'P0-03': ('454 条单行布局。未证明语音同步。',['layout.json','核对字幕.vtt']),
        'P0-04': ('沿用 OpenFilm，未验专业精修全部交互。',['OpenFilm/draft-plan.json']),
        'P0-05': (f"{spec['swaps']} 镜换源。仅离线修改 003 场景并撤销。",['changes.json','undo.jsonl']),
        'P0-07': ('换镜后入点不变。未验三锁交互。',['comparison.json']),
        'P0-08': (f"{spec['linked']} 镜涉及提示来源，裁切后 {spec['used']} 镜共 {spec['frames']} 帧。仅本地非商业。",['notices.json','OpenFilm/rights.json']),
        'P0-09': ('记录了镜头差异，未正式采用。',['六章对照.md','changes.json']),
        'P0-10': ('候选副本撤销恢复原摘要。未验正式历史或并发。',['undo.jsonl']),
        'P0-11': ('仅副本重开。正式工程重导须另证。',['undo.jsonl']),
        'P0-13': (f"14 图、262 个跳转点。低清背景 {spec['low']} 帧。未证明整片质量。",['seek-check.json','reveals.json','comparison.json']),
        'NFR-02': ('保留原版交付记录。未验崩溃恢复。',['原版交付.json']),
        'NFR-05': ('126 镜、39095 帧。规模不证明性能。',['comparison.json']),
        'P1-01': ('六章长片与指定 10–15 分钟用例分列。',['comparison.json']),
        'P1-03': ('旧声试排。未验新声和 ASR。',['补录稿.md','核对字幕.vtt']),
        'P1-05': ('本地时间码意见下载。未验正式工程评论。',['六章审片.html']),
    }
    if key.startswith('e9c12fef'):
        require(digest(package/'clock.json')=='a6fef44a41a9d69091873fc9995955b6203fd54ca5d28e91702aab84a352f56c','时钟报告')
        clock=load(package/'clock.json')
        require(clock['plan']==key and not clock['remaining'] and
                digest(package/'OpenFilm/film.html')==clock['after'],'时钟入口')
        delta['P0-04'][1].extend(['OpenFilm/film.html','clock.json'])
    evidence = {}
    for r in rows:
        k = r['id']
        text, files = delta.get(k,('本轮无新增证明。',[]))
        for f in files:
            evidence[f] = digest(package/f)
        r.update(previous_release=old[k]['release'],release_changed=k in changed,
                 trial_note=text,trial_files=files,history_inherited=False)
    return dict(candidate=key,scope='OFFLINE_TRIAL_ONLY',human_acceptance=False,
                intake=INTAKE,previous=EARLY,previous_intake=previous['source_intake']['sha256'],
                pending=['授权新题','八个标题和四个封面','独立封面审核','正式采用与重导','实音对齐','冻结独审'],
                rows=rows,sha256=evidence)


if __name__=='__main__':
    print(json.dumps(scope(Path(sys.argv[1])),ensure_ascii=False,indent=2))
