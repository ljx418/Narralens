"""Package local music comparisons in the common feedback desk."""
import sys,os,json,html,subprocess
from pathlib import Path
from style_cut import sha,read,write

def package(d):
    old=d.parent/'flow-r1'
    films=[]
    def add(id,title,movie,manifest,lead):
        shots=[dict(ref=id.split('-')[0]+'-'+str(c['id']),at=c['output_frame']/30,base=c['base']/30,duration=c['frames']/30) for c in read(manifest)['clips']]
        films.append(dict(id=id,title=title,sha=sha(movie),url=os.path.relpath(movie,d),lead=lead,shots=shots))
    for name,title in [('full','自动初剪 · 11 镜'),('swap','第 9 镜换源'),('action','A · 动作 8 镜'),('hold','B · 停顿 4 镜'),('undo','第 9 镜撤销')]:
        add('pet-'+name,title,d/name/'music.mp4',d/name/'manifest.json',[[0,'歌曲主导 · 无现场声']])
    plan=[[0,'现场声'],[6,'器乐主导'],[24,'现场声接管'],[31,'纯现场声']]
    for name,title,file,lead in [('new','大阪 · 主次修订',d/'osaka.mp4',plan),('old','大阪 · 上轮混音',old/'main/stroll.mp4',[[0,'现场声'],[5,'原混音 · 背景偏强'],[31,'现场声']]),('alt','大阪 · 减少避让',d/'alternate.mp4',plan),('restore','大阪 · 恢复',d/'restore.mp4',plan)]:
        add('travel-'+name,title,file,old/'main/manifest.json',lead)
    for key,title,file in [('raw','美食 · 现场声',old/'food/openfilm/export.mp4'),('test','美食 · 校准脉冲',d/'food.mp4')]:
        add('food-'+key,title,file,old/'food/manifest.json',[[0,'现场声主导']])
    pairs=[
        ['完整片','pet-full','pet-swap',0,'原版与模拟换镜只在第九镜不同。'],
        ['动作 / 停顿','pet-action','pet-hold',0,'同曲同窗，比较切点。'],
        ['第 9 镜','pet-full','pet-swap',24.6,'低置信落点，比较两个素材。'],
        ['大阪 · 听主次','travel-new','travel-old',8,'请切换听右版，比较音乐与环境声。'],
        ['大阪 · 交接','travel-new','travel-alt',21,'24 秒转回现场声。'],
        ['美食 · 校准','food-raw','food-test',5,'右版只含额外校准脉冲，非配乐。']]
    data=dict(flow=True,films=films,pairs=pairs,note='先看完整片。上排对应左侧，下排对应右侧，点镜号跳转。听感对照请按「听右版」。反馈请导出后保存在本机。',
        links=[dict(title='作品与证据',url='details.html'),dict(title='落点表',url='beats.csv')])
    template=Path(__file__).with_name('acceptance-template.html').read_text()
    (d/'acceptance.html').write_text(template.replace('__PACKAGE__',json.dumps(data,ensure_ascii=False).replace('<',r'\u003c')))
    import csv
    with (d/'beats.csv').open('w',encoding='utf-8-sig') as out:
        w=csv.writer(out)
        w.writerow(['版本','镜号','代理','入帧','出帧不含','原片峰帧','原片峰秒','输出峰帧','曲内拍点','目标瞬态或网格','取整误差ms','代理映射误差ms','置信','理由'])
        for key in ['full','action','hold','swap','undo']:
            for j,x in enumerate(read(d/key/'edit.json')['shots'],1):
                w.writerow([key,j,x['id'],x['start'],x['start']+x['frames'],x['source_frame'],x['source_sec'],x['peak_out'],x['beat'],x['hit'],x['error_ms'],x['proxy_error_ms'],x['confidence'],x['reason']])
    rows=[]
    for f in films:
        file=(d/f['url']).resolve()
        win=subprocess.check_output(['wslpath','-w',str(file)],text=True).strip()
        rows.append(f'<p><a href="{f["url"]}">{f["title"]}</a><br>{html.escape(win)}</p>')
    evidence=['beats.csv','full/edit.json','full/ranges.json','full/manifest.json','full/openfilm/preview.json','audiomap.json','scan.json','independent.json','osaka.json','food.json','qc.json','cost.json','notes.md']
    links=' · '.join(f'<a href="{s}">{s}</a>' for s in evidence if (d/s).is_file())
    (d/'details.html').write_text('<!doctype html><meta charset=utf-8><meta name="viewport" content="width=device-width"><title>作品与证据</title><style>body{background:#10151a;color:#ccd8da;max-width:860px;margin:auto;padding:4vw;line-height:1.7;font:16px/1.7 system-ui;overflow-wrap:anywhere}a{color:#cef57b}p{border-bottom:1px solid #38424c;padding-bottom:12px}</style><a href="acceptance.html">返回审片</a><h1>作品与证据</h1>'+html.escape((d/'notes.md').read_text()).replace('\n','<br>')+'<h2>本机文件</h2>'+''.join(rows)+'<h2>可恢复源与检测结果</h2>'+links)
if __name__=='__main__':package(Path(sys.argv[1]))
