"""Rank local, already registered alternatives. Does not mutate a shot or grant rights."""
import json, sys
from pathlib import Path

TOPICS = [
    ('人口与家庭','人 生活 养老 供养 医院 抚养 退休 劳动 年龄 就业',{'4','8','20','15','17'}),
    ('收入与消费','钱 财政 税 工资 收入 居民 负担 消费 购买 价格',{'7','14','15','8'}),
    ('物流与贸易','港 运输 贸易 供应 船 海 进口 出口 成本',{'12','18','19','Container_ship','Containerkraan','Cargo_ship','Leichtern','Angela','Opening'}),
    ('历史参照','历史 苏联 冷战 过去',{'3'}),
    ('工业与技术','工厂 制造 工业 生产 企业 技术 机器 AI 芯片 设备 效率',{'0','1','2','6','11','16'}),
    ('保障投入','维护 训练 军费 装备 保障',{'5','9','10'}),
]
def choose(text, rows, current, duration, missing=(), locked=False):
    if locked:
        return dict(intent='锁定', alternatives=[], gap=current in missing)
    topic=max(TOPICS,key=lambda t:sum(len(w) for w in t[1].split() if w in text))
    if not any(w in text for w in topic[1].split()):
        return dict(intent='缺少直接匹配，按上下文复核',alternatives=[],gap=True)
    options=[]
    for r in rows:
        matches=topic[2].intersection(r['after'])
        if (r['shot']==current or r['shot'] in missing or not matches or r['notice']
            or r['end_frame']-r['start_frame']<duration):
            continue
        options.append((len(matches)/len(r['after']),r['shot'],sorted(matches)))
    options.sort(key=lambda x:(-x[0],x[1]))
    return dict(intent=topic[0],alternatives=[dict(shot=s,related_sources=m) for _,s,m in options[:3]],gap=not options)
def main(root):
    f=root/'evidence'
    b=json.loads((f/'chapters-storyboard.json').read_text())
    rows=json.loads((root/'summary.json').read_text())['shots']
    assert [r['shot'] for r in rows]==[s['shot_id'] for s in b['shots']]
    for r in rows:
        reg=json.loads((f/('registration-'+r['shot']+'.json')).read_text())
        assert reg['http_status']==200 and reg['response']['asset_id']==next(s['asset_id'] for s in b['shots'] if s['shot_id']==r['shot'])
    result=[]
    for cue in b['subtitle_cues']:
        a,z=cue['start_frame'],cue['end_frame']
        for row in rows:
            start=max(a,row['start_frame'])
            end=min(z,row['end_frame'])
            if start>=end:continue
            shot=row['shot']
            choice=choose(cue['text'],rows,shot,row['end_frame']-row['start_frame'])
            result.append(dict(cue=cue['cue_id'],text=cue['text'],start=start,end=end,shot=shot,
                               sources=row['after'],notice=row['notice'],previous=row['before'],**choice))
    assert len({i['cue'] for i in result})==len(b['subtitle_cues'])
    assert choose('工厂',rows,'x',1,{r['shot'] for r in rows})['gap']
    assert not choose('工厂',rows,'x',1,locked=True)['alternatives']
    assert choose('工厂',rows,'x',1)['alternatives']
    (root/'options.json').write_text(json.dumps(result,ensure_ascii=False,indent=1))
    print(len(result),sum(bool(i['alternatives']) for i in result))
if __name__=='__main__':main(Path(sys.argv[1]))
