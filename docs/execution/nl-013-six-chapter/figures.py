"""Cross-check compiled source geometry against frozen datasets, and compute end holds."""
import csv,hashlib,json,math,re,sys
from pathlib import Path
from xml.etree import ElementTree as ET
root=Path(sys.argv[1])
data=Path('docs/execution/chat-to-video-v1/inputs/china-us-2040')
plan=json.loads((root/'source/draft-plan.json').read_text())
scenes=plan['storyboard']['explainer_scenes']
def check(i,path):
 raw=path.read_bytes()
 assert hashlib.sha256(raw).hexdigest()==scenes[i]['sources'][0]['sha256']
 return raw
def svg(i):
 return next(x['svg'] for x in scenes[i]['layers'][0]['primitives'] if 'svg' in x)
mva=json.loads(check(0,Path('docs/execution/nl-004-candidates/data/datasets.json')))['datasets'][0]
assert mva['dataset_id']=='DS-MVA-2024' and mva['estimate']
shares={a['country']:a['value'] for a in mva['values']}
assert sum(shares.values())==100
unit=ET.fromstring(svg(0))
for key,num in {'world':100,'china':shares['CHN'],'usa':shares['USA']}.items():
 assert len(unit.findall(f".//*[@id='{key}']/{{*}}rect"))==num
path=data/'full-film-preparation/population-chart-inputs.json'
ages=json.loads(check(4,path));check(5,path)
def series(code,year):
 v=ages['countries'][code]['age_population'][ages['years'].index(year)]
 assert len(v)==101
 return v
for idx,code in enumerate(['CHN','JPN','KOR','VNM']):
 v=series(code,2026)
 rects=ET.fromstring(svg(4)).findall(f".//*[@id='beat{idx}']/{{*}}rect")
 assert len(rects)==101
 for age,r in enumerate(rects):
  assert abs(float(r.get('width'))-13000*v[age]/sum(v))<=.501
  assert abs(float(r.get('y'))-(766-3.96*age))<.01
ratios=[]
for year in [2026,2040,2050]:
 v=series('CHN',year);ratios.append(sum(v[65:])*100/sum(v[15:65]))
assert [round(n) for n in ratios]==list(map(int,re.findall('约 (\\d+)',svg(5))))
assert [round(n)*6 for n in ratios]==[int(r.get('height')) for r in ET.fromstring(svg(5)).findall('.//{*}rect') if r.get('width')=='220']
inputs=list(csv.DictReader(check(6,data/'productivity-sensitivity-2026-2050.csv').decode().splitlines()))
paths=re.findall('<path d="(M33,[^"]+)',svg(6))
assert len(paths)==3 and len(inputs)==75
for path,g in zip(sorted(paths,key=lambda p:float(p.split(',')[-1]),reverse=True),[.025,.035,.045]):
 points=re.findall('[ML]([0-9.]+),([0-9.]+)',path)
 assert len(points)==25
 for t,(x,y) in enumerate(points):
  index=100*((1+g)*.995)**t
  row=next(a for a in inputs if float(a['productivity_growth'])==g and int(a['year'])==2026+t)
  assert math.isclose(index,float(row['output_index']))
  assert abs(float(x)-(33+1446.2821*t/24))<.02
  assert abs(float(y)-(478.71-(index-100)*454.07/155.002776))<.04
holds=[]
for s in scenes:
 hold=s['duration_frames']-max(a['end_frame'] for a in s['reveal_steps'])
 holds.append(dict(scene=s['scene_id'],start=s['timing_binding']['shot_start_frame'],hold_frames=hold,basis=s['sources'][0]['label']))
assert len(holds)==14
out=dict(shares=shares,age_bars=404,ratios=ratios,scenario_points=75,holds=holds)
(root/'figures.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
print(ratios,min(h['hold_frames'] for h in holds))
