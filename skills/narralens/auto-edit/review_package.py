"""Assemble the NL-022 offline review from verified, local candidate folders."""
import csv, json, os
from pathlib import Path
from html import escape
from style_cut import OUT, SRC, STUDIO, BASE, sha, read

VERSIONS = {
    'travel-walk-r2':'大阪 A · 城市漫游', 'travel-memory-r2':'大阪 B · 回忆速写',
    'travel-full':'大阪 · 完整候选', 'food-table':'小宇烧烤 · 餐桌片段',
    'travel-original':'大阪 · V4 原版', 'food-original':'烧烤 · V4 原版',
    'travel-reaction':'大阪 B · 第八镜改全幅', 'travel-restored':'大阪 B · 撤销重导'}
ROOT = OUT.parents[2]
def url(p,root=OUT):
    return os.path.relpath(p, root).replace(os.sep,'/')

def link(p,root=OUT):
    assert p.is_file(), p.name
    win = 'C:/workSpace/videoWorkLine/Narralens/' + p.relative_to(ROOT).as_posix()
    return f'<a href="{url(p,root)}">{escape(win.replace("/",chr(92)))}</a>'

def collect(k,title,writer,studio=STUDIO,root=OUT):
    group=k.split('-')[0]
    old=k.endswith('-original')
    folder=SRC/BASE[group] if old else studio/k
    movie=SRC/('travel-d1' if group=='travel' else 'food-r2-film')/'export.mp4' if old else folder/'openfilm/export.mp4'
    clips=read(folder/'manifest.json')['clips']
    audio=read(SRC/(group+'-director')/'manifest.json')['clips']
    edits=None if old else read(folder/'edit.json')['shots']
    shots=[]
    for i,c in enumerate(clips):
        ref=group+'-'+str(c['id'])
        at=c['output_frame']/30
        base=c.get('base',c['output_frame'])/30
        dur=c['frames']/30
        ph=c.get('photo') or {}
        photo=' '.join(ph.get(key,'') for key in ['ref','purpose','style']).strip()
        shot=dict(ref=ref,at=at,base=base,duration=dur,photo=photo)
        shots.append(shot)
        snd=c['start']
        if c.get('audio_origin'):
            snd=audio[edits[i]['slot']-1 if edits else i]['start']+(edits[i]['offset']/30 if edits else 0)
        writer.writerow([title,i+1,ref,round(at,4),round(at+dur,4),round(base,4),c['start'],c['end'],
            '静音' if c.get('mute') else round(snd,4),photo,round(at+ph['at']/30,4) if ph else '',
            round(at+(ph['at']+ph['frames'])/30,4) if ph else '',str(c.get('source','')).replace('/mnt/j/','J:/').replace('/',chr(92))])
    files=[movie,folder/'manifest.json']
    if not old:
        files += [folder/x for x in ['edit.json','selection.json','openfilm/film/film.html','pacing.json','cost.json']]
    audit=folder/'audit.json'
    metrics=''
    if not old:
        metrics=f"生成 {read(folder/'cost.json')['seconds']} 秒"
        if audit.exists():
            files.append(audit)
            a=read(audit)
            assert a['frames']==sum(c['frames'] for c in clips) and abs(a['seconds']-a['audio_duration'])<.05
            metrics+=f" · 解码 {a['decode_s']} 秒 · {len(a['photos'])} 处照片 · 黑帧索引 {a['black']} · 音频峰值 {a['peak']}"
    info=f'<h3>{title} · {sum(c["frames"] for c in clips)/30:.1f} 秒</h3>{metrics}<br>'+'<br>'.join(link(f,root) for f in files)
    return dict(id=k,title=title,url=url(movie,root),sha=sha(movie),shots=shots),info

def main():
    films=[]; details=[]
    with (OUT/'shots.csv').open('w',newline='',encoding='utf-8-sig') as f:
        writer=csv.writer(f)
        writer.writerow('版本 镜号 素材 成片入秒 成片出秒 原版对应秒 源入秒 源出秒 现场声源入秒 照片用途构图 照片入秒 照片出秒 本地源'.split())
        for k,title in VERSIONS.items():
            film,info=collect(k,title,writer)
            films.append(film);details.append(info)
    package=dict(films=films,links=[dict(title=t,url=u) for t,u in [('素材取舍','review.html'),('导演方案与证据','production.html'),('选段表','shots.csv')]],
        note='先比较大阪 A、B，再选完整候选与原版。留意大阪完整片 01:38.2、美食 00:02.6 的稳定性。关闭前请导出反馈。')
    template=Path(__file__).with_name('acceptance-template.html').read_text()
    assert template.count('__PACKAGE__')==1
    (OUT/'acceptance.html').write_text(template.replace('__PACKAGE__',json.dumps(package,ensure_ascii=False).replace('<',r'\u003c')))
    resources=[]
    for file in sorted(STUDIO.glob('*.resources')):
        rows=[json.loads(line) for line in file.read_text().splitlines() if line.strip()]
        if not rows: continue
        last=rows[-1]
        resources.append(f"<tr><td>{escape(file.stem)}<td>{last.get('exit_code','进行中')}<td>{last['time']-rows[0]['time']:.1f}<td>{last.get('sampled_peak_rss_bytes',0)/2**20:.1f}")
    extra=['acceptance.html','review.html','selection.json','shots.csv','studio/replay.json']
    if (OUT/'quality.json').exists():extra.append('quality.json')
    size=sum(p.stat().st_size for p in STUDIO.rglob('*') if p.is_file() and not p.is_symlink())
    page=Path(__file__).with_name('direction.html').read_text()
    page+= '<p>'+'<br>'.join(link(OUT/p) for p in extra)+'</p>'+''.join(details)
    page+=f'<h2>本次工作目录 {size/2**20:.1f} MiB</h2>含诊断、试剪、恢复证据，按文件逻辑大小计，非磁盘净增量。单片生成包含预检、代理与导出。开发试验、模型与核查另列。Token 和模型内部调用数未知。<table><tr><th>任务<th>退出码<th>墙钟秒<th>采样峰值 MiB'+''.join(resources)+'</table>'
    (OUT/'production.html').write_text(page)

if __name__=='__main__':main()
