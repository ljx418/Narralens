"""Optional chapter art for approved local proposals. Run inside the bounded export."""
import json, hashlib, shutil, re, os, secrets
from visual_methods import BY_METHOD
from studio_sources import plain, absent
from itertools import groupby
from pathlib import Path
import subprocess as sp
import folder_cut as fc


def sections(shots):
    """Use the same boundaries for render and progress, including single-shot inserts."""
    def section(pair):
        i,shot=pair
        return (shot.get('chapter'),i if 'artCue' in shot else None)
    return groupby(enumerate(shots),key=section)


def prepare(dest,edit,*,probe_only=False,cache_only=False):
    shots=edit['shots']
    result={}
    for (chapter,insert),group in sections(shots):
        entries=list(group)
        if not any('sceneCopy' in shot for _,shot in entries):
            continue
        fc.require(edit['collection']=='knowledge' and 1<=len(entries)<=6 and
                   all(s['mute'] and isinstance(s.get('sceneCopy'),str) for _,s in entries),'scene')
        style=entries[0][1]['scene']
        fc.require(style in BY_METHOD and all(s['scene']==style for _,s in entries),'scene')
        stage=dest/f'{style}-{entries[0][0]}'
        if not probe_only:stage.mkdir()
        payload=dict(scene=style,lines=[s['sceneCopy'] for _,s in entries],frames=[s['frames'] for _,s in entries])
        if insert is not None:
            cue=entries[0][1]['artCue']
            fc.require(style=='door' and cue in ('门把停顿','松手回桌'),'scene')
            payload['artCue']=cue
        if style=='parcel':payload['chapter']=chapter
        if not probe_only:fc.write(stage/'copy.json',payload)
        tool=Path(__file__).with_name('illustrated-chapter.ts')
        script=tool.with_name(style+'-scene.js')
        current=fc.sha(script)
        version=entries[0][1].get('sceneVersion',current)
        fc.require(isinstance(version,str) and re.fullmatch('[0-9a-f]{64}',version) and
                   all(s.get('sceneVersion',current)==version for _,s in entries),'scene version')
        tool_hash=fc.sha(tool)
        # Preserve verified chapter pixels for unchanged entry points only.
        if style!='fridge' and tool_hash=='30d01701d38221e00fd26c5972f4a2e5ec575c8d91b932d2e5f89c21d62ddabf':
            tool_hash='5e0123b14be13766906739814f75803c07097ddddfd8331c09c09405712baf4a'
        if style!='units' and tool_hash=='5e0123b14be13766906739814f75803c07097ddddfd8331c09c09405712baf4a':
            tool_hash='c9c1b9bd0a57979ef9e717f0a0f03513346abdf53411e633cb2a3fa3f2ca32d4'
        if style!='press' and tool_hash=='c9c1b9bd0a57979ef9e717f0a0f03513346abdf53411e633cb2a3fa3f2ca32d4':
            tool_hash='aa6cadecb777dd983b25487d437bee9dc2181d4340bd7b27611b5953d2850ccb'
        if insert is None and tool_hash=='aa6cadecb777dd983b25487d437bee9dc2181d4340bd7b27611b5953d2850ccb':
            tool_hash='886a6c0e95901f0394369402a60e8a796bf37714100fae099c55c724b10d9083'
        if style!='commute' and tool_hash=='886a6c0e95901f0394369402a60e8a796bf37714100fae099c55c724b10d9083':
            tool_hash='c41476de6fcc01eb725182e14934146afca43326958811951ba70e61b845e0ac'
        if style!='parcel' and tool_hash=='c41476de6fcc01eb725182e14934146afca43326958811951ba70e61b845e0ac':
            tool_hash='5b5c6b5342bd9a141d42a559b26d9d9a69d9ae6676a6efc8d01e9ad277759de3'
        if style!='stopwatch' and tool_hash=='5b5c6b5342bd9a141d42a559b26d9d9a69d9ae6676a6efc8d01e9ad277759de3':
            tool_hash='bb372492a7249071f7b73dea62f8ac3d635c8bb51815c28778181a8c620ad080'
        if style!='bamboo' and tool_hash=='bb372492a7249071f7b73dea62f8ac3d635c8bb51815c28778181a8c620ad080':
            tool_hash='f891d45c110edb9abf28ce3a203e9eef73406555e240ef8597a9795c1d26048c'
        if style!='dispatch' and tool_hash=='f891d45c110edb9abf28ce3a203e9eef73406555e240ef8597a9795c1d26048c':
            tool_hash='772e7507259bdf13c2696d518bb32cf60578b569e145ebceddd73552ffe1ecf3'
        if style!='door' and tool_hash=='772e7507259bdf13c2696d518bb32cf60578b569e145ebceddd73552ffe1ecf3':
            tool_hash='420886e3cc80ca1a663e003de5ef1bcc427a101a250eeb977304f5901a4f1baf'
        if style!='keys' and tool_hash=='420886e3cc80ca1a663e003de5ef1bcc427a101a250eeb977304f5901a4f1baf':
            tool_hash='153857e16500b338e421a5f36dc1929270589cc80ef4422d8ea3d86a10a35772'
        if style!='review' and tool_hash=='153857e16500b338e421a5f36dc1929270589cc80ef4422d8ea3d86a10a35772':
            tool_hash='d067457e3e0e62e0eea4d80395e1059b8c662b4f2d96acde110adbab5a28f18e'
        # Adding the history entry point leaves both existing HTML outputs byte-identical.
        if style in ('mail','time') and tool_hash=='d067457e3e0e62e0eea4d80395e1059b8c662b4f2d96acde110adbab5a28f18e':
            tool_hash='10b32934cdc520b4503ad21506a5a12ac5ef0477edb6c594bb2df62e7dbf21e9'
        key=hashlib.sha256(json.dumps([payload,tool_hash,version],
                                      sort_keys=True).encode()).hexdigest()
        # Only the registered work's own illustrated chapters are eligible.
        base=dest.parent.parent.parent
        cache=None
        if dest.parent.name=='work' and base.name=='.narralens':
            home=base/'scene-cache'
            if probe_only and absent(home):return False
            if not probe_only:home.mkdir(exist_ok=True)
            cache=plain(home)/(key+'.mp4')
        reused=False
        if cache and not absent(cache) and not absent(cache.with_suffix('.json')):
            if fc.sha(plain(cache))==fc.read(plain(cache.with_suffix('.json'))).get('sha'):
                if not probe_only:shutil.copyfile(cache,stage/'chapter.mp4')
                reused=True
        if probe_only:
            if not reused:return False
            continue
        if not reused:
            fc.require(not cache_only,'chapter cache expired')
            # Previous revisions can reuse verified pixels, never run code from a work folder.
            fc.require(version==current,'stale')
            sp.run(['node_modules/.bin/tsx',tool,stage.resolve()],check=True)
            fc.require(fc.sha(script)==version,'stale')
        movie=stage/'chapter.mp4'
        count=0
        for index,shot in entries:
            result[index]=(movie,count)
            count+=shot['frames']
        measured=json.loads(sp.check_output(['ffprobe','-v','error','-select_streams','v:0','-show_entries',
            'stream=nb_frames,r_frame_rate,width,height','-of','json',movie]))['streams'][0]
        fc.require(measured==dict(nb_frames=str(count),r_frame_rate='30/1',width=1920,height=1080),'scene clock')
        digest=fc.sha(movie)
        if reused:fc.require(digest==fc.read(plain(cache.with_suffix('.json'))).get('sha'),'stale')
        if cache and not reused and absent(cache) and absent(cache.with_suffix('.json')):
            store_chapter(cache,movie,digest)
        fc.write(stage/'reuse.json',dict(key=key,sha=digest,reused=reused))
    return True if probe_only else result


def store_chapter(cache,movie,digest):
    # Never leave an incomplete file under the reusable name.
    tmp=cache.with_name('.'+secrets.token_hex(12)+'.part')
    try:
        with tmp.open('xb') as out,movie.open('rb') as src:
            shutil.copyfileobj(src,out)
        fc.require(fc.sha(tmp)==digest,'incomplete')
        os.link(tmp,cache)
        fc.write(cache.with_suffix('.json'),dict(sha=digest))
    finally:
        tmp.unlink(missing_ok=True)
