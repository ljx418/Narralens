#!/usr/bin/env python3
"""Validate explanatory semantics; compile authoring source to Archify v2, not video."""
import argparse
import hashlib
import json
import re
from pathlib import Path

ID = re.compile(r'^[a-z][a-z0-9_-]{0,63}$')
KINDS = {'condition', 'sequence', 'association', 'causal', 'feedback', 'part_of'}


def compile_source(s):
    def need(ok, why):
        if not ok:
            raise ValueError(why)
    def fields(obj, required, optional=()):
        need(isinstance(obj, dict), 'object required')
        need(set(required) <= obj.keys(), 'missing fields: '+str(set(required)-obj.keys()))
        need(obj.keys() <= set(required)|set(optional), 'unknown fields: '+str(obj.keys()-set(required)-set(optional)))
    def words(value, name, limit):
        need(isinstance(value, str) and 0 < len(value.strip()) <= limit, name+' empty/too long')
        need(not any(ord(c)<32 for c in value), name+' control character')
    def ident(value):
        need(isinstance(value,str) and ID.fullmatch(value), 'invalid stable ID')
    def integer(value, name):
        need(type(value) is int and value >= 0, name+' must be nonnegative integer')

    fields(s, ['format','id','question','misconception','takeaway','boundaries','narration','sources','lanes','nodes','relations','main_path','steps'])
    need(s['format']=='narralens.concept-author@1', 'unknown author format')
    ident(s['id'])
    for name in ['question','misconception','takeaway']:
        words(s[name],name,100)
    need(isinstance(s['boundaries'],list) and 1 <= len(s['boundaries']) <= 5,'one to five boundaries required')
    for text in s['boundaries']: words(text,'boundary',100)
    fields(s['narration'],['paragraph_id','text','text_sha256'],['audio_sha256'])
    words(s['narration']['paragraph_id'],'paragraph_id',80)
    words(s['narration']['text'],'narration text',4000)
    need(hashlib.sha256(s['narration']['text'].encode()).hexdigest()==s['narration']['text_sha256'],'narration hash mismatch')
    for k in ['text_sha256','audio_sha256']:
        if k in s['narration']: need(isinstance(s['narration'][k],str) and re.fullmatch('[0-9a-f]{64}',s['narration'][k]),'invalid '+k)
    for name,lo,hi in [('sources',0,20),('lanes',1,4),('nodes',2,8),('relations',1,14),('steps',1,8)]:
        need(isinstance(s[name],list) and lo<=len(s[name])<=hi,name+' count outside authoring limits')
    source_ids=set()
    for src in s['sources']:
        fields(src,['id','reference','support'])
        ident(src['id']); need(src['id'] not in source_ids,'duplicate source'); source_ids.add(src['id'])
        words(src['reference'],'source reference',500); words(src['support'],'source support',500)
    lanes=set()
    for lane in s['lanes']:
        fields(lane,['id','label']);ident(lane['id']);words(lane['label'],'lane label',20)
        need(lane['id'] not in lanes,'duplicate lane');lanes.add(lane['id'])
    nodes={}
    for n in s['nodes']:
        fields(n,['id','lane','col','label','detail'])
        ident(n['id']);need(n['id'] not in nodes,'duplicate node');nodes[n['id']]=n
        need(n['lane'] in lanes,'unknown lane');integer(n['col'],'col');need(n['col']<=5,'col too large')
        words(n['label'],'node label',20);words(n['detail'],'node detail',36)
    relations={};touch=set();pairs=set()
    for e in s['relations']:
        fields(e,['id','from','to','kind','label','epistemic','source_ids'])
        ident(e['id']);need(e['id'] not in relations and e['id'] not in nodes,'duplicate relation or cross-kind ID');relations[e['id']]=e
        need(e['from'] in nodes and e['to'] in nodes and e['from']!=e['to'],'invalid endpoints')
        need((e['from'],e['to']) not in pairs,'duplicate directed relationship');pairs.add((e['from'],e['to']));touch.update([e['from'],e['to']])
        need(e['kind'] in KINDS,'unknown relation kind'); words(e['label'],'relation label',28)
        need(e['epistemic'] in {'evidenced','hypothesis','illustrative'},'unknown epistemic class')
        need(isinstance(e['source_ids'],list) and all(type(x) is str for x in e['source_ids']),'invalid source IDs')
        need(len(e['source_ids'])==len(set(e['source_ids'])) and set(e['source_ids'])<=source_ids,'unknown/duplicate source IDs')
        need(e['epistemic']!='evidenced' or len(e['source_ids'])>0,'evidenced relation needs source')
        need(e['kind']!='causal' or e['epistemic']=='evidenced','unverified causal relation: use hypothesis/condition explicitly')
    need(touch==set(nodes),'isolated concept node')
    path=s['main_path'];need(isinstance(path,list) and len(path)>=2 and all(isinstance(x,str) for x in path),'invalid main path')
    need(len(path)==len(set(path)) and set(path)<=set(nodes),'main path duplicate/unknown node')
    need(all((a,b) in pairs for a,b in zip(path,path[1:])),'main path edge missing')
    # Multi-input explanations can converge: require one weakly connected graph,
    # not every input to descend from the main path's first node.
    reachable={path[0]}
    for _ in nodes:
        reachable|={e['to'] for e in s['relations'] if e['from'] in reachable}
        reachable|={e['from'] for e in s['relations'] if e['to'] in reachable}
    need(reachable==set(nodes),'disconnected concept graph')
    shown=set();last=-1;last_anchor=-1;steps=[];step_ids=set();timing_mode=None
    for step in s['steps']:
        fields(step,['id','anchor','show','purpose'],['frame'])
        ident(step['id']);need(step['id'] not in step_ids,'duplicate step ID');step_ids.add(step['id'])
        words(step['anchor'],'narration anchor',100);words(step['purpose'],'reveal purpose',120)
        anchor_at=s['narration']['text'].find(step['anchor'],last_anchor+1)
        need(anchor_at>=0,'anchor missing or out of narration order');last_anchor=anchor_at
        mode='frame' in step
        need(timing_mode is None or timing_mode==mode,'mixed measured/unmeasured timing');timing_mode=mode
        if mode:
            need('audio_sha256' in s['narration'],'frame requires audio hash');integer(step['frame'],'frame')
            need(step['frame']>last,'frames must strictly increase');last=step['frame']
        need(isinstance(step['show'],list) and all(isinstance(x,str) for x in step['show']),'invalid show IDs')
        ids=step['show'];need(ids and len(ids)==len(set(ids)) and set(ids)<=set(nodes)|set(relations),'unknown/duplicate show ID')
        need(not shown.intersection(ids),'element revealed twice');shown.update(ids)
        for x in ids:
            if x in relations: need({relations[x]['from'],relations[x]['to']}<=shown,'relation revealed before endpoint')
        steps.append(step)
    need(shown==set(nodes)|set(relations),'unrevealed explanation elements')
    wf={'schema_version':2,'diagram_type':'workflow','meta':{'title':s['question'],'locale':'zh-CN','quality_profile':'showcase'},'lanes':s['lanes'],
        'nodes':[{'id':n['id'],'lane':n['lane'],'col':n['col'],'type':'backend','label':n['label'],'sublabel':n['detail']} for n in s['nodes']],
        'edges':[{'id':e['id'],'from':e['from'],'to':e['to'],'label':e['label'],'role':'main' if (e['from'],e['to']) in set(zip(path,path[1:])) else ('return' if e['kind']=='feedback' else 'branch')} for e in s['relations']],
        'mainPath':path,'cards':[{'dot':'amber','title':'推论边界','items':s['boundaries']}]}
    story={'format':'narralens.concept-story@1','id':s['id'],'narration':s['narration'],'misconception':s['misconception'],'takeaway':s['takeaway'],'relations':s['relations'],'steps':steps,'timing':'AUDIO_ANCHORED' if timing_mode else 'SEMANTIC_ORDER_ONLY_NOT_VIDEO_FRAMES','sources':s['sources'],'status':'AUTHOR_SOURCE_NOT_NATIVE_OR_ADOPTED'}
    return wf,story


def main():
    ap=argparse.ArgumentParser();ap.add_argument('source',type=Path);ap.add_argument('output',type=Path);args=ap.parse_args()
    raw=args.source.read_bytes()
    try:
        s=json.loads(raw);wf,story=compile_source(s)
    except (ValueError,TypeError,KeyError) as exc:
        ap.exit(1,'AUTHOR_SOURCE_REJECTED: '+str(exc)+'\n')
    args.output.mkdir(parents=True,exist_ok=True)
    outputs={}
    for filename,obj in [('diagram.workflow.json',wf),('story.json',story)]:
        data=(json.dumps(obj,ensure_ascii=False,indent=2)+'\n').encode(); dest=args.output/filename
        if dest.exists(): ap.exit(1,'OUTPUT_EXISTS: use a fresh attempt directory\n')
        outputs[filename]=(data,hashlib.sha256(data).hexdigest())
    if (args.output/'receipt.json').exists(): ap.exit(1,'OUTPUT_EXISTS: receipt\n')
    for filename,(data,_) in outputs.items(): (args.output/filename).write_bytes(data)
    receipt={'source_sha256':hashlib.sha256(raw).hexdigest(),'outputs':{k:v[1] for k,v in outputs.items()},'semantic_structure':'PASS','archify':'NOT_RUN','visual':'NOT_RUN','native_video':'NOT_RUN','adopted':False}
    (args.output/'receipt.json').write_text(json.dumps(receipt,ensure_ascii=False,indent=2)+'\n')
    print(json.dumps(receipt,ensure_ascii=False))

if __name__=='__main__': main()
