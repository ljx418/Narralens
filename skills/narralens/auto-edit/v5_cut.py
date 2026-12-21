"""Build a fresh V5 source-range candidate from the local signed-off selection."""
import argparse
import re
from pathlib import Path
from style_cut import BASE, OUT, SRC, STUDIO, build, read

REVIEW=OUT.parent/'NL-029'

def proposal(topic):
    travel=topic=='travel'
    cut=read(STUDIO/('travel-full' if travel else 'food-table')/'edit.json')
    base=read(SRC/BASE[topic]/'manifest.json')['clips']
    for i in range(len(cut['shots']),len(base)):
        cut['shots'].append(dict(slot=i+1,offset=0,frames=base[i]['frames'],mute=False))
    # Hold chapter titles and photo windows. Compress only the intervening beats.
    trims=({2:111,3:156,5:144,11:108,12:126,15:147,18:150,24:90,26:144,30:147}
           if travel else {3:123,9:114,13:168,14:144,15:156,17:111})
    bridges=({2:'J',6:'L',11:'J',15:'L',21:'J',29:'L'} if travel else {3:'L',8:'J',11:'L',13:'J'})
    for s in cut['shots']:
        i=s['slot']
        if i in trims:
            if base[i-1]['caption'] or s.get('photo'):raise ValueError('protected shot')
            s['frames']=min(s['frames'],trims[i])
        if i in bridges:s['bridge']=bridges[i]
        s['reason']=('章节留读' if base[i-1]['caption'] else s.get('photo',{}).get('purpose')
                     or ('收紧段尾，提前进入下一动作' if i in trims else '保留原顺序与现场节奏'))
    return cut

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('name')
    parser.add_argument('--edit',type=Path)
    args=parser.parse_args()
    if not re.fullmatch('(food|travel)-[a-z0-9-]+',args.name):parser.error('fresh candidate name')
    topic=args.name.split('-')[0]
    cut=read(args.edit) if args.edit else proposal(topic)
    if cut['collection']!=topic:parser.error('topic mismatch')
    build(cut,REVIEW/args.name)
