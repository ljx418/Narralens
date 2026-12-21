"""Offline three-topic screening package, only include files present on disk."""
from pathlib import Path
import csv,json
from review_package import collect,link,url,read,sha,STUDIO,OUT
from v5_cut import REVIEW as D

def main():
    films=[];details=[]
    versions={'travel-v5':'大阪 · 现场声','travel-full':'大阪 · 上轮照片版','travel-original':'大阪 · V4',
              'food-v5':'烧烤 · 现场声','food-original':'烧烤 · V4','food-table':'烧烤 · 上轮短版',
              'food-repro':'烧烤 · 换镜试验','food-local-8':'烧烤 · 第八镜全幅','food-local-11':'烧烤 · 再改第十一镜','food-local-0':'烧烤 · 撤销重导'}
    with (D/'shots.csv').open('w',newline='',encoding='utf-8-sig') as f:
        w=csv.writer(f)
        w.writerow('版本 镜号 素材 成片入秒 成片出秒 原版对应秒 源入秒 源出秒 现场声源入秒 照片用途构图 照片入秒 照片出秒 本地源'.split())
        for key,title in versions.items():
            studio=STUDIO if key in ('travel-full','food-table') else D
            if not key.endswith('original') and not (studio/key/'cost.json').exists():continue
            film,info=collect(key,title,w,studio,D)
            films.append(film);details.append(info)
    extra=['shots.csv','city.json','knowledge/story.json','knowledge/film.html','food-repro-report.json','replay.json','costs.json','director.md','food-repro-voice.json','atlas.html','knowledge/motion.js']
    for name,title in [('city','大阪 · 前一分钟器乐试混'),('knowledge','剪辑室 · 待看素材怎么选')]:
        movie=D/(name+'.mp4')
        if not movie.is_file():continue
        shots=films[0]['shots'] if name=='city' else [dict(ref=f'K{i+1}',at=i*6,duration=6,base=i*6,photo='') for i in range(5)]
        films.append(dict(id='travel-city' if name=='city' else 'knowledge-v5',title=title,shots=shots,url=url(movie,D),sha=sha(movie)))
        details.append('<h3>'+title+'</h3>'+link(movie,D))
    pack=dict(films=films,links=[dict(title=t,url=u) for t,u in [('素材取舍','../NL-022/review.html'),('文件与验证','production.html'),('选段表','shots.csv')]],
              note='大阪先对照两版节奏，再听器乐。烧烤比较原版和换镜。知识片请单看，静音为设计选择。意见仅本轮有效，请导出保存。')
    template=Path(__file__).with_name('acceptance-template.html').read_text()
    (D/'acceptance.html').write_text(template.replace('__PACKAGE__',json.dumps(pack,ensure_ascii=False).replace('<',r'\u003c')))
    (D/'production.html').write_text('''<!doctype html><meta charset=utf-8><meta name="viewport" content="width=device-width"><title>三片交付记录</title>
<style>body{max-width:940px;margin:5vw auto;padding:1rem;background:#10171c;color:#eee;font:16px/1.8 system-ui;overflow-wrap:anywhere}a{color:#82dfcc}h3{margin-top:2em}</style>
<a href="acceptance.html">← 返回审片</a><h1>三片交付记录</h1>本机试剪，禁止外发。两部实拍沿用代理内原字幕，不加第二轨。桥接与照片在快速预览中合成，修改须从 edit.json 重导。知识片按页修改。正式工程未写入。<p>'''+
    '<br>'.join(link(D/x,D) for x in extra if (D/x).exists())+'</p>'+''.join(details))
if __name__=='__main__':main()
