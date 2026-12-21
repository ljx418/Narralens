"""Local, immutable drafts for the NL-029 co-creation pass."""
import argparse
from copy import deepcopy
from pathlib import Path
from style_cut import read, write, OUT, build, validate
from flow_trial import shots
from flow_check import check

def draft(name,brief=None):
    brief=brief or {}
    if name=='main':
        # Preserve titled windows. Give each location a continuous hold.
        cut=shots('travel',[(i,{2:120,5:135,11:120,12:144,18:159,24:96,30:153}.get(i)) for i in range(1,34)])
        cut['intent']=dict(audience=brief.get('audience','初访观众'),
            goal=brief.get('goal','连续观察'),required=[],voice='同期声，不加虚构解说',
            chapters=[[1,8,'进入与适应'],[9,18,'保留行走的连续时间'],[19,28,'停下来观察'],[29,33,'留给现场声收尾']])
        for s in cut['shots']:
            s['reason']='沿用第七镜去头保护' if s['offset'] else '按原序保留空间线索，取消相册遮幅'
        return cut
    cut=shots('food',[(i,None) for i in range(5,11)])
    cut['shots'][3]['photo']=dict(ref='food-6',at=18,frames=52,style='pip',purpose='补充细节')
    cut['intent']=dict(goal='跨题复测连续观察，保留动作与现场声',voice='现场声',chapters=[[5,10,'从动作到停顿']])
    if name in ['photo','quiet']:
        cut['shots'][3]['photo'].update(style='full',purpose='细节停顿')
        cut['origin']='模拟局改，非用户意见'
    if name=='quiet':cut['shots'][4]['mute']=True
    return cut

def gates(cut,base,selection):
    # Sandbox mutations never change the creator's choices.
    c=base[cut['shots'][0]['slot']-1]
    key=cut['collection']+'-'+str(c['id'])
    for override in [dict(status='exclude'),dict(start=c['start']+0.5),dict(mute=True)]:
        altered=deepcopy(selection)
        altered[key].update(override)
        try:check(cut,base,altered)
        except ValueError:continue
        raise AssertionError('missed constraint')
    restored=deepcopy(selection)
    restored[key].update(required=True)
    assert check(cut,base,restored)[0]['required']
    return dict(simulated=True,exclude=True,trim=True,mute=True,restore_required=True)

def run(folder,name,edit,brief=None):
    cut=read(edit) if edit else draft(name,brief)
    selection=read(OUT/'selection.json')
    base,_=validate(cut,selection)
    proof=check(cut,base,selection)
    evidence=gates(cut,base,selection) if name in ('main','food') else {}
    dest=folder/name
    build(cut,dest)
    write(dest/'constraints.json',dict(shots=proof,gates=evidence))

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('folder',type=Path)
    p.add_argument('name',choices=['food','main','photo','quiet','undo','independent'])
    p.add_argument('--edit',type=Path)
    p.add_argument('--brief',type=Path,help='Local audience and goal for main draft only')
    a=p.parse_args()
    if a.name in ('independent','undo') and not a.edit:p.error('supply the saved edit')
    if a.brief and (a.edit or a.name!='main'):p.error('--brief requires a fresh main draft')
    run(a.folder,a.name,a.edit,read(a.brief) if a.brief else None)
