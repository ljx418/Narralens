"""Package local trials using the existing synchronized review template."""
from pathlib import Path
import sys,json
from style_cut import read,sha

def package(folder):
    versions=[]
    for key,name,title,file in [
        ('walk','walk','A 漫游 · 6 镜','compare.mp4'),('pulse','pulse','B 跳切 · 12 镜','compare.mp4'),
        ('natural','walk','A 同画面 · 现场声','openfilm/export.mp4'),
        ('stroll','main','大阪 · 连续漫游＋少量器乐','stroll.mp4'),
        ('main','main','大阪 · 同画面纯现场声','openfilm/export.mp4'),
        ('food','food','跨题 · 烧烤','openfilm/export.mp4'),
        ('photo','photo','局改一 · 照片','openfilm/export.mp4'),
        ('quiet','quiet','局改二 · 静音','openfilm/export.mp4'),
        ('undo','undo','撤销 · 烧烤','openfilm/export.mp4'),
        ('independent','independent','独立复现','openfilm/export.mp4')]:
        d=folder/{'quiet':'fixed','independent':'independent-fix'}.get(name,'')/name
        movie=d/file
        if not movie.is_file() or not (d/'cost.json').exists():continue
        topic='food' if name in ['food','photo','quiet','undo','independent'] else 'travel'
        shots=[]
        for c in read(d/'manifest.json')['clips']:
            shots.append(dict(ref=topic+'-'+str(c['id']),at=c['output_frame']/30,base=c['base']/30,
                duration=c['frames']/30,photo=(c.get('photo') or {}).get('purpose','')))
        versions.append(dict(id=topic+'-'+key,title=title,sha=sha(movie),url=movie.relative_to(folder).as_posix(),shots=shots))
    if any(f['id']=='travel-stroll' for f in versions):
        versions.sort(key=lambda f: {'travel-stroll':0,'travel-main':1}.get(f['id'],2))
    links=[dict(title=t,url=u) for t,u in [('编导与证据','details.html'),('选段与约束','shots.csv')] if (folder/u).exists()]
    payload=dict(films=versions,links=links,flow=True,note='完整片左侧含少量器乐，右侧纯现场声。音乐在 5–31 秒，按听右版对照。右侧听到片尾或无对应画面时，声音退回主看。请在关闭前导出反馈。')
    template=Path(__file__).with_name('acceptance-template.html').read_text()
    (folder/'acceptance.html').write_text(template.replace('__PACKAGE__',json.dumps(payload,ensure_ascii=False).replace('<',r'\u003c')))
if __name__=='__main__':package(Path(sys.argv[1]))
