"""Local cover from a candidate. Captions are data, never browser markup."""
from html import escape
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright


def cover(folder,title,kicker,seconds,variant='wide',palette='cool',*,offline_svg=False):
    if variant not in ('wide','detail') or palette not in ('cool','warm'):
        raise ValueError('cover variant or palette')
    if not 0<len(title.strip())<=10 or len(kicker)>25 or not seconds>=0:
        raise ValueError('short title and nonnegative time needed')
    source=folder/'openfilm/export.mp4'
    if not source.is_file() or not source.resolve().is_relative_to(folder.resolve()):
        raise ValueError('candidate required')
    alt=variant=='detail'
    warm=palette=='warm'
    x,y=(170,830) if alt else (148,475)
    ink,accent,shadow=('#ffca54','#ff6335','#321211') if warm else ('#fbf7e9','#85d6c7','#071c2b')
    svg=f'''<svg font-family="WenQuanYi Zen Hei" width="1920" height="1080" xmlns="http://www.w3.org/2000/svg">
<defs><linearGradient id="g" x2="{0 if alt else 1}" y2="0" y1="{1 if alt else 0}">
<stop stop-color="{shadow}" stop-opacity=".89"/><stop offset=".87" stop-opacity="0"/></linearGradient></defs>
<rect width="1920" height="1080" fill="url(#g)"/><path d="M{x} {y-210}h108" stroke="{accent}" stroke-width="14"/>
<text x="{x}" y="{y}" font-size="152" font-weight="{'bold' if warm else 'normal'}" fill="{ink}">{escape(title)}</text>
<text x="{x+9}" y="{y+100}" font-size="43" letter-spacing="7" fill="#fff">{escape(kicker)}</text></svg>'''
    if kicker=='knowledge':
        # Reserve the left column for type. Original imagery remains on the right.
        cut=4 if title.startswith('AI时代') else (len(title)+1)//2
        first,last=escape(title[:cut]),escape(title[cut:])
        size=min(157,796//max(1,cut,len(title)-cut))
        svg=f'''<svg font-family="WenQuanYi Zen Hei" width="1920" height="1080" xmlns="http://www.w3.org/2000/svg">
<path fill="#103d37" d="M0 0H1030L940 1080H0Z"/>
<path fill="#dc5434" d="M1030 0h14L954 1080h-14Z"/>
<circle cx="138" cy="142" r="18" fill="#f46d43"/>
<text x="180" y="158" font-size="46" fill="#efe9d9">观点手记</text>
<text x="100" y="496" font-size="{size}" font-weight="bold" fill="#f4bf63">{first}</text>
<text x="106" y="722" font-size="{size}" font-weight="bold" fill="#faf3e6">{last}</text>
<path d="M112 815Q420 780 780 812" fill="none" stroke-width="12" stroke="#ef6842"/>
</svg>'''
    dest=folder/('cover-'+variant)
    dest.mkdir()
    (dest/'type.svg').write_text(svg)
    if offline_svg:
        # Existing FFmpeg/librsvg backend for the browser-free review encode profile.
        subprocess.run(['ffmpeg','-v','error','-nostdin','-n','-i',dest/'type.svg',
                        '-frames:v','1','-threads','1',dest/'type.png'],check=True)
    else:
        with sync_playwright() as pw:
            browser=pw.chromium.launch()
            page=browser.new_page(viewport={'width':1920,'height':1080},offline=True)
            page.set_content('<style>body{margin:0;font-family:WenQuanYi Zen Hei}</style>'+svg)
            page.locator('body>svg').screenshot(path=dest/'type.png',omit_background=True)
            browser.close()
    graph='[0:v]'+('crop=iw*0.75:ih*0.75,' if alt else '')+'scale=1920:1080[bg];[bg][1:v]overlay'
    output=dest/'cover.jpg'
    subprocess.run(['ffmpeg','-n','-nostdin','-v','error','-ss',str(seconds),'-i',source,
                    '-i',dest/'type.png','-filter_complex',graph,'-frames:v','1','-q:v','2',output],check=True)
    if not output.is_file():raise ValueError('no frame at requested position')
    return output
