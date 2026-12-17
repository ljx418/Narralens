from pathlib import Path
import csv, gzip, json, hashlib, openpyxl, math
p=Path('docs/execution/chat-to-video-v1/inputs/china-us-2040')
def load(n):return json.loads((p/n).read_text())
def sha(f):
 with f.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
workbook=p/'attachments/pwt110.xlsx'
wpp=p/'attachments/WPP2024_single_age_medium.csv.gz'
assert sha(workbook)==load('pwt-recalculation.json')['file_sha256']
assert sha(wpp)==load('un-original-verification.json')['source_sha256']
wb=openpyxl.load_workbook(workbook,read_only=True,data_only=True)
it=wb['Data'].values
cols=next(it)
raw={}
for line in it:
 r=dict(zip(cols,line))
 if r['countrycode'] in ['CHN','USA'] and 1985<=r['year']<=2023:
  assert r['emp']>0 and r['avh']>0
  raw[r['countrycode'],r['year']]=r['rgdpo']/(r['emp']*r['avh'])
wb.close()
history=list(csv.DictReader((p/'pwt-historical-1985-2023.csv').open()))
assert len(raw)==len(history)==78
for r in history:assert math.isclose(raw[r['countrycode'],int(r['year'])],float(r['output_per_hour_rgdp_o']),rel_tol=1e-12)
ratio=raw['USA',2023]/raw['CHN',2023]
print(len(raw),raw['USA',2023],raw['CHN',2023],ratio,flush=True)
assert round(ratio,1)==4.7
ages=load('full-film-preparation/population-chart-inputs.json')
expected={(code,year,i):val for code,c in ages['countries'].items() for year,row in zip(ages['years'],c['age_population'],strict=True) for i,val in enumerate(row)}
assert len(expected)==10908
diff=[]
with gzip.open(wpp,'rt',encoding='utf-8-sig') as f:
 for line in f:
  if not any(x in line for x in (',CHN,',',KOR,',',JPN,',',VNM,')):continue
  r=next(csv.reader([line]))
  if r[3] not in ages['countries'] or int(r[12])>2050:continue
  assert r[11]=='Medium'
  v=expected.pop((r[3],int(r[12]),int(r[15])))
  diff.append(abs(v-round(float(r[19])*1000)))
print(len(diff),max(diff),sum(x>50 for x in diff))
assert not expected and max(diff)<=50
