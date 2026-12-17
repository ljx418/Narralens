"""Build an offline, non-submittable rehearsal sheet using Draqiva's CPU parser."""
from pathlib import Path
import hashlib, json, re, runpy, sys

def sha(data):
    return hashlib.sha256(data).hexdigest()

def rehearsal(bundle, draqiva):
    manifest = (bundle/'SHA256SUMS').read_bytes()
    if sha(manifest) != '062100a4d073bfcdb43e5953258abe79e7041a99b1d45c2208caa07bac1a45d8':
        raise ValueError('expected frozen r2')
    files = {name: digest for digest, name in (line.split('  ', 1) for line in manifest.decode().splitlines())}
    def read(name):
        data = (bundle/name).read_bytes()
        if sha(data) != files[name]:
            raise ValueError(name)
        return data.decode()
    draft = json.loads(read('OpenFilm/draft-plan.json'))
    revision = json.loads(read('comparison.json'))['digest']
    scripts = {p['paragraph_id']: p['text'] for p in draft['script']['paragraphs']}
    edits = {}
    for line in read('补录稿.md').splitlines():
        if not line.startswith('- '):
            continue
        key, direction, words = re.fullmatch(r'- (c\d\d-p\d\d)（([^）]+)）(.+)', line).groups()
        if key not in scripts or key in edits:
            raise ValueError(key)
        edits[key] = direction, words
    if len(edits)!=6 or len({k[:3] for k in edits})!=6:
        raise ValueError('chapter coverage')
    # Corrections for the next take, never edit the frozen sheet.
    edits['c02-p04'] = ('“钥匙交到你手上”后换气，轻读车的比喻', edits['c02-p04'][1])
    edits['c04-p05'] = ('两句问话稍停，强调可能',
        '所以我一直想问，到了二〇四〇年，有没有可能同时看到两件事？工厂能造的东西越来越复杂，装备的维护和补给也更跟得上了。可回到家里，照护老人要花的钱、要请的假，哪一样少了？再翻翻地方财政的账，公共服务的钱又从哪儿来？工业和军事能力仍在增强，经济追赶的速度、居民负担和财政承受力，却可能各走各的。')
    edits['c06-p05'] = ('第一句收短，紧接举例，结尾放慢',
        '可这五件事，偏偏还会互相影响。打个比方，一条航线绕了远，运费涨了，工厂也许得多备一批货。钱压在仓库里，原来打算换的设备，还换不换？当然，代价越高，各方也可能越谨慎。所以我不会把五个假设的概率加起来。哪一步影响贸易，哪一步影响技术交流，哪一步又要财政掏钱？把这条路画出来，缺哪一段证据，才看得清楚。')
    sys.path.insert(0, str(draqiva))
    api = runpy.run_path(str(draqiva/'docs/narralens-voice/check_feimao_plan.py'))
    workflow = api['Workflow']().version
    baseline = json.loads((draqiva/'docs/narralens-voice/feimao-plan.json').read_text())
    if workflow != baseline['workflow'] or sha(api['FEIMAO'].read_bytes()) != baseline['feimao_source_sha256']:
        raise ValueError('workflow or parser drift')
    parser = api['parser_module']()
    spans = {}
    end = 0
    for shot in draft['storyboard']['shots']:
        key = shot['paragraph_id']
        if key in spans and spans[key][1] != end:
            raise ValueError('split paragraph')
        start = spans.get(key, (end,))[0]
        end += shot['duration_frames']
        spans[key] = (start, end)
    if end != 39095 or set(spans) != set(scripts) or len(scripts) != 43:
        raise ValueError('timeline drift')
    def parse(text, **delivery):
        plan = api['build'](parser, text, **delivery)
        spoken = ''.join(s['text'] for s in api['speech'](plan))
        if spoken != re.sub(r'\[pause=\d+ms\]', '', text):
            raise ValueError('spoken text changed')
        return dict(speed=plan['speed'], tasks=plan['backend_plan'])
    rows = []
    for key, original in scripts.items():
        if key not in edits:
            continue
        direction, text = edits[key]
        rows.append(dict(id=key, old=original, direction=direction, text=text,
                         old_frames=spans[key], old_sha256=sha(original.encode()),
                         text_sha256=sha(text.encode()), new_timecode=None,
                         cpu=parse(text, extra_instruction=direction)))
    first = '我老觉得这事儿有个矛盾。[pause=350ms]要说美国相对衰弱了，那它在人工智能和芯片上的优势，怎么解释？'
    second = '到了发工资那天，工人的银行卡里能多出多少钱？'
    cases = dict(base=parse(first), serious=parse(first,emotion='serious'),
                 slower=parse(first,speed='slow'), pause=parse(first.replace('350','700')),
                 stress=parse(first,extra_instruction='重读相对，问句尾音轻抬。'),
                 second=parse(second), second_stress=parse(second,extra_instruction='重读多少钱，问句尾音轻抬。'))
    assert cases['slower']['speed']==.9 and cases['base']['speed']==1
    assert cases['slower']['tasks']==cases['base']['tasks']
    for a,b in [('base','serious'),('base','stress'),('second','second_stress')]:
        assert cases[a]['tasks'][0]['instruction']!=cases[b]['tasks'][0]['instruction']
    for k,n in [('base',.35),('pause',.7)]:
        assert [x['seconds'] for x in cases[k]['tasks'] if x['kind']=='Silence']==[n]
    return dict(revision=revision, workflow=workflow, parser_sha256=baseline['feimao_source_sha256'],
                audio_generated=False, submitted=False, authorization_verified=False,
                paragraphs=rows, retained=[k for k in scripts if k not in edits], cases=cases)

if __name__=='__main__':
    print(json.dumps(rehearsal(*[Path(x).resolve() for x in sys.argv[1:]]),ensure_ascii=False,indent=2))
