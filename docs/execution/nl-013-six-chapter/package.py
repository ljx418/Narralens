"""Prepare Windows comparison material for the same offline cut, without copying caches."""
from pathlib import Path
import hashlib,json,shutil,sys
root=Path(sys.argv[1])
dest=Path(sys.argv[2])
if (dest/'SHA256SUMS').exists():sys.exit('冻结包禁止写入')
old=dest.parent/'Narralens-Quality-1216'
def read(p):return json.loads(p.read_text())
def digest(p):
 with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def copy(p,target,sha=None):
 if not target.exists():
  target.parent.mkdir(parents=True,exist_ok=True)
  shutil.copyfile(p,target)
 assert digest(target)==(sha or digest(p)),target
draft=read(root/'draft.json')
comparison=read(root/'comparison.json')
assert comparison['digest']==draft['plan_digest']==read(root/'changes.json')['candidate']
delivery=read(old/'delivery.json')
assert delivery['snapshot_id']=='1e6ecae4c80dc2914d87822eb085ed44b13a2807f02fbe4f27009ff8f1b809d3'
assert delivery['project_id']==draft['project_id']
assert digest(old/'六章图解.mp4')==delivery['artifact_ref']['sha256']
dest.mkdir(exist_ok=True)
footage=comparison['digest']=='e9c12fef482ea17badc7eb3c668402b94eb2d6bcb88f6f4c93f06f03054e7d70'
if footage:
 copy(root/'clock.json',dest/'clock.json')
 assert digest(root/'source/film.html')==read(root/'clock.json')['after']
if footage or comparison['digest'].startswith('50240f97'):
 copy(Path(__file__).with_name('来源复核.md'),dest/'来源复核.md')
for file in draft['files']:
 rel=file['relative_path']
 assert '..' not in Path(rel).parts and not Path(rel).is_absolute()
 copy(root/'source'/rel,dest/'OpenFilm'/rel,file['sha256'])
copy(root/'source'/draft['subtitles'][0]['path'],dest/'核对字幕.vtt')
for name in ['comparison.json','figures.json','layout.json','changes.json','proof.jpg']:copy(root/name,dest/name)
for name in ['reveals.json','seek-check.json','notices.json','undo.jsonl','proof-30.png','proof-94.png']:
 if (root/name).is_file():copy(root/name,dest/name)
copy(Path(__file__).with_name('voice-next.md' if footage else 'voice.md'),dest/'补录稿.md')
copy(old/'delivery.json',dest/'原版交付.json')
script=read(dest/'OpenFilm/draft-plan.json')['script']['paragraphs']
edits=read(root/'changes.json')['swaps']
lines=(dest/'补录稿.md').read_text().splitlines()
report=['# 六章审片对照 · 旧声试排','',f"候选 {draft['plan_digest']}，对照原工程修订 4。时间码为分、秒、帧（30 fps）。仅限本地非商业核对。补录稿未入片。",'']
for row in lines:
 if not row.startswith('- c0'):continue
 key=row[2:9]
 text=next(a['text'] for a in script if a['paragraph_id']==key)
 start=next(z['new'] for z in comparison['timeline'] if key in z['shot'])
 report.extend([f'## {key} · {start}',f'原声稿　{text}','',f'补录稿　{row[9:]}',''])
report.extend(['## 图解最终状态停留','','|起点|场景|停留秒数|来源或解释范围|','|---|---|---|---|'])
for f in read(root/'figures.json')['holds']:
 n=f['start'];report.append(f"|{n//1800:02}:{n//30%60:02}:{n%30:02}|{f['scene']}|{f['hold_frames']/30:.2f}|{f['basis']}|")
report.extend(['','## 机位与低清背景','','所有素材为说明画面，不证明国别、因果或预测。按原始裁切后高度统计，包含遮挡。完整权利见 OpenFilm/rights.json。','','|原时间|现时间|镜头|采用原镜头|低于 1080 帧数|','|---|---|---|---|---|'])
for z in comparison['timeline']:
 low=sum(a['length'] for a in comparison['usage'] if a['target']==z['shot'] and a['height']<1080)
 report.append(f"|{z['old']}|{z['new']}|{z['shot']}|{z['from_shot'] if z['from_shot']!=z['shot'] else '保留'}|{low}|")
(dest/'六章对照.md').write_text('\n'.join(report)+'\n')
print('verified files',len(draft['files']),draft['plan_digest'])
