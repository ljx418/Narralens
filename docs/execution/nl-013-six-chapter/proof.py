from playwright.sync_api import sync_playwright
from PIL import Image
import io,sys
from pathlib import Path
root=Path(sys.argv[1])
with sync_playwright() as p:
 b=p.chromium.launch(args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1920,'height':1080},device_scale_factor=0.25)
 errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 sheet=Image.new('RGB',(960,270*7))
 pages=sorted((root/'source/scenes').glob('*.html'))
 assert len(pages)==14
 for i,f in enumerate(pages):
  page.goto(f.as_uri())
  page.evaluate("window.film.ready")
  page.evaluate("window.film.frame(100)")
  sheet.paste(Image.open(io.BytesIO(page.screenshot())),(i%2*480,i//2*270))
 b.close()
 sheet.save(str(root/'proof.jpg'),quality=92)
 assert not errors,errors
