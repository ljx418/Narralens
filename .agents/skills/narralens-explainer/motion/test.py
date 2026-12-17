"""Run with Python Playwright, a generated project folder and local Chrome binary."""
from pathlib import Path
import sys,json
from playwright.sync_api import sync_playwright
from build import recipes,validate
out=Path(sys.argv[1]).resolve()
data=json.loads((out/'dataset.json').read_text())
validate(data)
for k,v in [('months',['Jan']*12),('sales',[[1,2,3,-1]]*12),('channels',[['X',2,3]]*3),('source',''),('bubble',[]),('orders',[])]:
    try:validate({**data,k:v})
    except ValueError:continue
    raise AssertionError(k)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=sys.argv[2],args=['--disable-dev-shm-usage','--renderer-process-limit=1'])
    page=b.new_page(viewport={'width':1280,'height':720})
    errors=[]
    page.on('pageerror',lambda err:errors.append(str(err)))
    for key in recipes:
        page.goto((out/(key+'.html')).as_uri())
        page.evaluate('window.film.ready')
        def seek(t):
            return page.evaluate('''t=>{
              film.frame(t)
              for (const n of document.querySelectorAll('text')){
                const r=n.getBoundingClientRect()
                if (r.x<0||r.right>1280||r.top<0||r.bottom>720) throw Error(n.textContent)
              }
              const s=document.querySelector('svg').innerHTML
              if (/NaN|Infinity/.test(s)) throw Error('geometry')
              return s
            }''',t)
        early=seek(.25)
        mid=seek(2.45)
        assert early!=mid and seek(4.5)==seek(5.95) and seek(2.45)==mid,key
        assert not errors,errors
        print(key,'PASS')
    b.close()
