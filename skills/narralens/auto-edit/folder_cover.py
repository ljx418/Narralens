"""Local cover from a candidate. Captions are data, never browser markup."""
from html import escape
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright


def _door_detail(title):
    """Paper-cut detail. Keep title and artwork separate for subtitle-free thumbnails."""
    split = next((i + 1 for i, c in enumerate(title[:-1]) if c in '，、：'), 0)
    if not split:
        split = title.find('为什么')
    if split <= 0:
        split = (len(title)+1)//2
    first, second = title[:split].rstrip('，、：'), title[split:]
    size = min(208, 1030 // max(len(first), len(second), 1))
    top = 393 if second else 550
    return f'''<svg width="1920" height="1080" xmlns="http://www.w3.org/2000/svg" font-family="WenQuanYi Zen Hei">
<rect width="1920" height="1080" fill="#182e28"/>
<path fill="#1f3b33" d="M0 0H1292V796H0Z"/>
<path fill="#12211d" d="M0 796H1920V1080H0Z"/>
<path fill="#426055" d="M0 774H1292V786H0Z"/>
<path fill="#12211d" d="M1220 0H1920V796H1220Z"/>
<path fill="#f8cd8c" d="M1260 0H1870V796H1260Z"/>
<path fill="#ffedbd" d="M1260 0H1454V796H1260Z"/>
<path fill="#dea25e" d="M1260 796H1550L976 1080H236Z"/>
<path fill="#ffdf99" d="M1260 796H1494L882 1080H236Z"/>
<path fill="#573f30" d="M1450 0H1920V931L1450 796Z"/>
<path fill="#79543b" d="M1478 0H1920V919L1478 790Z"/>
<path fill="#50382c" d="M1534 0H1870V339L1534 316ZM1534 520L1870 573V826L1534 744Z"/>
<path fill="#604530" d="M1550 0H1870V322L1550 299ZM1550 541L1870 592V826L1550 747Z"/>
<circle cx="1557" cy="416" r="57" fill="#392c22"/>
<circle cx="1550" cy="408" r="50" fill="#e4a85c"/>
<path d="M1550 410l164 22" stroke="#573f30" stroke-width="35" stroke-linecap="round"/>
<path d="M1550 398l164 22" stroke="#ffe5a8" stroke-width="33" stroke-linecap="round"/>
<path d="M1390 789C1406 830 1326 914 1244 921S907 854 819 932S574 964 627 884S801 880 827 958Q834 1008 666 1041" fill="none" stroke="#9b6336" stroke-width="24" transform="translate(6 8)"/>
<path d="M1390 789C1406 830 1326 914 1244 921S907 854 819 932S574 964 627 884S801 880 827 958Q834 1008 666 1041" fill="none" stroke="#d1412b" stroke-width="24"/>
<path d="M692 1035l-72 14" stroke="#732a1b" stroke-width="26"/>
<g transform="translate(1070 720) rotate(-9)">
<path fill="#12211d" opacity=".52" d="M-58 323L536 319 596 273 56 273Z"/>
<g transform="translate(20 44) rotate(7 266 144)">
<rect width="544" height="282" fill="#896441"/><rect y="-12" width="544" height="282" fill="#d2ad77"/>
</g>
<rect x="-16" y="21" width="544" height="282" fill="#9a724b"/>
<rect x="-16" y="12" width="544" height="282" fill="#e6c898"/>
<rect width="544" height="282" fill="#efd19a"/>
<path fill="#f8e5ba" d="M0 282L272 94 544 282Z"/>
<path fill="#b88b58" d="M0 0L276 202 544 0Z"/>
<path fill="#fff2d5" d="M0 0L272 185 544 0Z"/>
<circle cx="272" cy="176" r="54" fill="#183e35"/>
<circle cx="272" cy="176" r="42" stroke="#ffd18c" stroke-width="4" fill="none"/>
<path d="M272 148V176L297 189" fill="none" stroke="#fff2d5" stroke-width="8" stroke-linecap="round"/>
</g>
<g font-weight="bold" font-size="{size}">
<text x="106" y="{top}" fill="#fff1cf">{escape(first)}</text>
<text x="106" y="611" fill="#f8cd8c">{escape(second)}</text>
</g></svg>'''


def _ticket_detail(title):
    """A perforated ticket turns into a route, without asserting a departure time."""
    parts=title.split('，',1) if 0 < title.find('，') < len(title)-1 else [title]
    if len(parts)==1:
        n=(len(title)+1)//2
        parts=[title[:n],title[n:]]
    first,last=map(escape,parts)
    size=min(211,948//max(map(len,parts)))
    blocks=''.join(f'<rect x="{x}" y="{y}" width="49" height="19" fill="#ffcf79"/>'
                   for x in range(1160,1930,97) for y in range(155,970,69)
                   if (x+y)%5 in (1,3))
    holes=''.join(f'<circle cx="{x}" cy="584" r="9" fill="#10283d"/>' for x in range(18,570,34))
    return f'''<svg width="1920" height="1080" xmlns="http://www.w3.org/2000/svg" font-family="WenQuanYi Zen Hei">
<rect width="1920" height="1080" fill="#10283d"/>
<path fill="#1d4056" d="M1100 1080V400H1280V0H1540V410H1710V209H1920V1080Z"/>
{blocks}
<circle cx="1680" cy="213" r="153" fill="#ffcf79"/>
<g transform="translate(1110 97) rotate(11 290 445)">
<rect x="18" y="30" width="580" height="890" fill="#091c29"/>
<rect width="580" height="890" fill="#fff0ca"/>
<path d="M80 426H190L395 201H501" stroke="#be482e" stroke-width="33" fill="none"/>
<path d="M79 426V204H246" stroke="#24786d" stroke-width="19" fill="none"/>
<g fill="#fff0ca" stroke="#10283d" stroke-width="16">
<circle cx="80" cy="426" r="32"/><circle cx="290" cy="316" r="26"/><circle cx="501" cy="201" r="31"/></g>
<rect y="584" width="580" height="306" fill="#be482e"/>{holes}
<path d="M81 752H497M412 671L497 752L412 833" stroke="#fff0ca" stroke-width="34" fill="none"/>
</g>
<path d="M104 225H315" stroke="#be482e" stroke-width="25"/>
<g font-weight="bold" font-size="{size}">
<text x="94" y="492" fill="#fff0ca">{first}</text>
<text x="94" y="760" fill="#ffcf79">{last}</text>
</g></svg>'''


def door_jpeg(folder,title):
    return illustrated_jpeg(folder,title,'door')


def illustrated_jpeg(folder,title,style):
    art={'door':_door_detail,'ticket':_ticket_detail}[style]
    # The illustration is opaque. Do not decode the film or access its sound.
    path=folder/(style+'.svg')
    path.write_text(art(title),encoding='utf-8')
    target=folder/'cover.jpg'
    subprocess.run(['ffmpeg','-v','error','-nostdin','-n','-i',path,
                    '-frames:v','1','-threads','1','-q:v','2',target],check=True,timeout=15)
    return target


def cover(folder,title,kicker,seconds,variant='wide',palette='cool',*,offline_svg=False):
    if variant not in ('wide','detail') or palette not in ('cool','warm'):
        raise ValueError('cover variant or palette')
    if not 0<len(title.strip())<=(16 if kicker in ('review','history','keys','door','dispatch','bamboo','stopwatch','parcel') else 10) or len(kicker)>25 or not seconds>=0:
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
    if kicker=='history':
        # Blank seal face and an ink cord. No replica or invented historical lettering.
        cut=title.find('影响')+2 if 0<title.find('影响')<7 else (len(title)+1)//2
        size=min(170,1030//max(cut,len(title)-cut))
        svg=f'''<svg font-family="WenQuanYi Zen Hei" width="1920" height="1080" xmlns="http://www.w3.org/2000/svg">
<rect width="1920" height="1080" fill="#eee6d3"/>
<path d="M100 127H1810 M100 974H1810" stroke="#7b614a" stroke-width="3"/>
<text x="123" y="250" font-size="48" letter-spacing="12" fill="#903222">制度史  /  地方治理</text>
<g transform="rotate(-10 1490 568)">
<path d="M1250 372h510v510h-510z" fill="#8a6c48" opacity=".16"/>
<path d="M1230 334h510v510h-510z" fill="#b8432c"/>
<path d="M1255 359h460v460h-460z" stroke="#f6e7c6" fill="none" stroke-width="7"/>
<path d="M1340 462h312v195h-312z" fill="#5d231d" opacity=".42"/>
<path d="M1360 429h264v190h-264z" fill="#214a42"/>
<path d="M1378 447h228v154h-228z" fill="#38665b"/>
<path d="M1492 524 C1544 264 1144 296 1300 174 S1640 200 1640 -110" stroke="#72261f" stroke-width="30" fill="none"/>
<path d="M1492 524 C1544 264 1144 296 1300 174 S1640 200 1640 -110" stroke="#cf5135" stroke-width="18" fill="none"/>
</g>
<text x="110" y="511" font-size="{size}" font-weight="bold" fill="#223e37">{escape(title[:cut])}</text>
<text x="110" y="735" font-size="{size}" font-weight="bold" fill="#a53622">{escape(title[cut:])}</text>
</svg>'''
    if kicker=='review':
        cut=title.find('格外')
        if not 0<cut<len(title):cut=(len(title)+1)//2
        size=min(164,950//max(cut,len(title)-cut))
        svg=f'''<svg font-family="WenQuanYi Zen Hei" width="1920" height="1080" xmlns="http://www.w3.org/2000/svg">
<rect width="1920" height="1080" fill="#122c30"/>
<path d="M1120 0H1920V1080H1080L1510 630V410Z" fill="#225054"/>
<path d="M1170 0L1500 410H1640L1900 0Z" fill="#79978c"/>
<path d="M1490 620H1660L1920 1080H970Z" fill="#d4b886"/>
<rect x="1502" y="410" width="136" height="217" fill="#fff7d3"/>
<g transform="translate(52 0) rotate(12 1430 620)">
<path d="M1210 351H1650V878H1210Z" fill="#0a1f27" opacity=".42"/>
<path d="M1180 330H1620V853H1180Z" fill="#fcf0ce"/>
<path d="M1228 403h180m-180 78h334m-334 52h245m-245 52h334m-334 52h150" stroke="#51736d" stroke-width="15"/>
<g transform="rotate(-26 1463 707)" fill="#c24126">
<rect x="1308" y="627" width="310" height="160" fill="none" stroke="#c24126" stroke-width="12"/>
<text x="1463" y="747" font-size="112" text-anchor="middle" font-weight="bold">退回</text>
</g></g>
<path d="M112 204H180" stroke="#fc784c" stroke-width="14"/>
<text x="210" y="222" fill="#d1e1d1" font-size="49" letter-spacing="10">组织观察</text>
<text x="102" y="514" fill="#fff0cf" font-size="{size}" font-weight="bold">{escape(title[:cut])}</text>
<text x="102" y="742" fill="#ff9064" font-size="{size}" font-weight="bold">{escape(title[cut:])}</text>
</svg>'''
    if kicker=='keys':
        cut=title.find('为什么')
        if cut<=0:cut=(len(title)+1)//2
        size=min(164,980//max(cut,len(title)-cut))
        svg=f'''<svg font-family="WenQuanYi Zen Hei" width="1920" height="1080" xmlns="http://www.w3.org/2000/svg">
<rect width="1920" height="1080" fill="#191d32"/>
<path d="M1010 1080L1240 0H1920V1080Z" fill="#556ec5"/>
<circle cx="1490" cy="295" r="163" stroke="#ffefcc" stroke-width="34" fill="#191d32"/>
<g transform="translate(1450 412) rotate(21)">
<path d="M-46 0H46V312H126V384H46V451H123V538H-46Z" fill="#ff634b"/>
<circle r="115" fill="#ff634b"/><circle r="48" fill="#191d32"/></g>
<g transform="translate(1530 414) rotate(-23)">
<path d="M-46 0H46V312H126V384H46V451H123V538H-46Z" fill="#ffc352"/>
<circle r="115" fill="#ffc352"/><circle r="48" fill="#191d32"/></g>
<path d="M1432 447Q1496 474 1555 444" fill="none" stroke="#ffefcc" stroke-width="34"/>
<text x="111" y="197" fill="#80dbbc" font-size="49" letter-spacing="10">编辑部夜话</text>
<text x="96" y="495" font-weight="bold" font-size="{size}" fill="#ffefcc">{escape(title[:cut])}</text>
<text x="96" y="706" font-weight="bold" font-size="{size}" fill="#ffc352">{escape(title[cut:])}</text>
<text x="108" y="900" fill="#ffefcc" font-size="62">钥匙串先下班了。</text>
</svg>'''
    if kicker=='door':
        cut=title.find('为什么')
        if cut<=0:cut=(len(title)+1)//2
        if '时代' in title[:cut]:
            cut=title.index('时代')+2
        eyebrow='省下来的时间，归谁？' if '累' in title and 'AI' in title.upper() else ''
        size=min(187,965//max(cut,len(title)-cut))
        svg=f'''<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" font-family="WenQuanYi Zen Hei">
<rect width="1920" height="1080" fill="#113d39"/>
<path d="M1090 870H1740L1920 1080H494Z" fill="#ffce77"/>
<path d="M1090 870V88H1740V870Z" fill="#ffe6a5"/>
<circle cx="1580" cy="440" r="95" fill="#fff7dd"/>
<path d="M1200 678H1480V603H1570V679H1640V562H1740V870H1200Z" fill="#f1ad61"/>
<path d="M1280 732H1550V800H1650V712H1740V870H1280Z" fill="#b05c39"/>
<path d="M1090 870V88L1430 194V800Z" fill="#28645a"/>
<path d="M1130 165L1380 239V750L1130 799Z" fill="#1e534c"/>
<circle cx="1374" cy="511" r="38" fill="#113d39"/>
<path d="M1374 511H1260" stroke="#ffcc75" stroke-width="22" stroke-linecap="round"/>
<g transform="translate(1050 770) rotate(-11)">
<rect x="-9" y="18" width="420" height="244" fill="#3f261a" opacity=".36"/>
<rect width="420" height="244" fill="#ebd1a1"/>
<path d="M0 244L210 82L420 244Z" fill="#f5e7c8"/>
<path d="M0 0L210 169L420 0Z" fill="#9e784b" opacity=".45"/>
<path d="M0 0L210 149L420 0Z" fill="#fff2d1"/>
<circle cx="210" cy="148" r="45" fill="#b73525"/><circle cx="210" cy="143" r="38" fill="#da5434"/>
<path d="M210 116V143L232 151" fill="none" stroke="#ffce83" stroke-width="7" stroke-linecap="round"/>
</g>
<text x="111" y="206" font-size="60" fill="#ffce77">{eyebrow}</text>
<text x="104" y="487" font-size="{size}" fill="#fff1cf" font-weight="bold">{escape(title[:cut])}</text>
<text x="104" y="705" font-size="{size}" fill="#ffce77" font-weight="bold">{escape(title[cut:])}</text>
</svg>'''
    if kicker=='door' and alt:
        svg=_door_detail(title)
    if kicker=='parcel':
        cut=title.find('格外')
        if cut<=0:cut=(len(title)+1)//2
        size=min(168,990//max(cut,len(title)-cut))
        bars=''.join(f'<path d="M{i} 0v62" stroke-width="{2+i%7}"/>' for i in range(0,350,10))
        svg=f'''<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" font-family="WenQuanYi Zen Hei">
<defs><pattern id="paper" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M0 0h16M0 9h9" stroke="#bf8e52" opacity=".2"/></pattern></defs>
<rect width="1920" height="1080" fill="#dab587"/><rect width="1920" height="1080" fill="url(#paper)"/>
<path d="M0 71H1920M0 993H1920" stroke="#ae7640" stroke-width="52" opacity=".45"/>
<g transform="translate(1460 535) rotate(10)">
<rect x="-289" y="-346" width="660" height="800" fill="#825934"/>
<rect x="-320" y="-379" width="660" height="800" fill="#2b4c7e"/>
<rect x="-341" y="-420" width="660" height="800" fill="#fff9e9"/>
<path d="M-341 -248H319M-341 158H319" stroke="#202837" stroke-width="6"/>
<text x="-288" y="-310" font-size="62" fill="#202837">收件楼层</text>
<text x="-181" y="59" font-size="302" font-weight="bold" fill="#202837">7</text><text x="40" y="46" font-size="152">楼</text>
<path d="M-308 -130l70 -73V65" stroke="#c4432b" stroke-width="32" fill="none" stroke-linejoin="round"/>
<g transform="translate(-275 230)" stroke="#202837">{bars}</g>
<g transform="translate(175 230) rotate(-27)" stroke="#c4432b" fill="none"><circle r="124" stroke-width="12"/><circle r="109" stroke-width="3"/><text x="-79" y="26" font-size="78" fill="#c4432b">复核</text></g></g>
<text x="99" y="290" font-size="65" fill="#7b281d">一只包裹，三张错单</text>
<text x="89" y="530" fill="#15253b" font-weight="bold" font-size="{size}">{escape(title[:cut])}</text>
<text x="89" y="750" fill="#15253b" font-weight="bold" font-size="{size}">{escape(title[cut:])}</text>
<path d="M104 836H495" stroke="#a93622" stroke-width="17"/></svg>'''
    if kicker=='stopwatch':
        cut=title.find('格外')
        if cut<=0:cut=(len(title)+1)//2
        size=min(176,1000//max(cut,len(title)-cut))
        ticks=''.join(f'<path d="M0 -258v{32 if i%5==0 else 14}" transform="rotate({i*6})" stroke-width="{8 if i%5==0 else 4}"/>' for i in range(60))
        svg=f'''<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" font-family="WenQuanYi Zen Hei">
<defs><pattern id="grid" width="54" height="54" patternUnits="userSpaceOnUse"><path d="M54 0H0V54" stroke="#254367" fill="none" stroke-width="2"/></pattern>
<g id="dial"><path d="M0 -260V-357M-47 -357H47M182 -182L231 -231" stroke="#fab546" stroke-width="42" stroke-linecap="round"/>
<circle r="294" fill="#fff0ce" stroke="#182f4b" stroke-width="20"/>
<g stroke="#183558">{ticks}</g><path d="M0 44V-199" stroke="#152f50" stroke-width="18" stroke-linecap="round"/>
</g></defs>
<rect width="1920" height="1080" fill="#132a48"/><rect width="1920" height="1080" fill="url(#grid)"/>
<g transform="translate(1410 389) rotate(-23) scale(.90)"><use href="#dial"/><path d="M0 0L179 -87" stroke="#de452f" stroke-width="16"/><circle r="21" fill="#112741"/></g>
<g transform="translate(1610 769) rotate(18)"><use href="#dial"/><path d="M0 0L-134 142" stroke="#de452f" stroke-width="16"/><circle r="21" fill="#112741"/></g>
<g transform="translate(1220 778) rotate(-14)"><path d="M-165 -102H165V102H-165Z" fill="#f05537"/><path d="M-165 -102L0 -208L165 -102Z" fill="#ae372b"/>
<rect x="-135" y="-182" width="270" height="245" fill="#fff0ce"/>
<path d="M-100 -142H-20M-100 -105H99M-100 -74H52" fill="none" stroke="#183558" stroke-width="10"/>
<path d="M-165 -102L0 21L165 -102V102H-165Z" fill="#f05537"/>
<path d="M-165 102L-26 1M165 102L26 1" stroke="#a9372b" stroke-width="7"/></g>
<text x="99" y="212" font-size="58" fill="#ffc255">一份合同，两只秒表</text>
<text x="89" y="497" fill="#fff0ce" font-weight="bold" font-size="{size}">{escape(title[:cut])}</text>
<text x="89" y="724" fill="#ffc255" font-weight="bold" font-size="{size}">{escape(title[cut:])}</text>
</svg>'''
    if kicker=='bamboo':
        cut=title.find('影响')
        if cut<1:cut=(len(title)+1)//2
        size=min(182,978//max(cut,len(title)-cut))
        strips=[]
        for j,glyph in enumerate('七×八＝？'):
            x=109*j
            y=[0,-35,-2,31,9][j]
            color=['#e5b671','#edca88','#f6d595','#dfb66d','#f3cd82'][j]
            strips.append(f"""<g transform="translate({x} {y})">
<path d="M0 6L88 0L94 641L70 665L0 655Z" fill="{color}"/>
<path d="M7 24V637M19 135L14 565M80 30V606" stroke="#a77240" opacity=".46" stroke-width="3"/>
<text x="47" y="350" font-size="80" text-anchor="middle" fill="#30211c">{glyph}</text>
</g>""")
        rings=''.join(f'<circle r="{i}" fill="none" stroke="#509e89" stroke-width="{w}"/>' for i,w in [(372,3),(397,8),(412,2),(470,26),(506,3),(628,2)])
        svg=f'''<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" font-family="WenQuanYi Zen Hei">
<rect width="1920" height="1080" fill="#092929"/>
<g transform="translate(1520 510)" opacity=".55">{rings}</g>
<g transform="translate(1190 242) rotate(-10)">{''.join(strips)}
<path d="M-18 89H558M-18 566H558" stroke="#642e1b" stroke-width="16"/>
<path d="M-18 84H546M-18 561H546" stroke="#a6552e" stroke-width="6"/></g>
<path d="M104 217H176" stroke="#f29c56" stroke-width="10"/>
<text x="202" y="236" font-size="58" fill="#a8debd">井底的乘法表</text>
<text x="92" y="509" fill="#f6e7bd" font-weight="bold" font-size="{size}">{escape(title[:cut])}</text>
<text x="92" y="713" fill="#f6e7bd" font-weight="bold" font-size="{size}">{escape(title[cut:])}</text>
<text x="112" y="955" font-size="36" fill="#a8debd">里耶  /  简牍意象演绎</text></svg>'''
    if kicker=='dispatch':
        cut=title.find('影响')
        if cut<=0:cut=(len(title)+1)//2
        size=min(172,1040//max(cut,len(title)-cut))
        svg=f'''<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" font-family="WenQuanYi Zen Hei">
<rect width="1920" height="1080" fill="#162443"/>
<path d="M0 880H600L810 980H1040L1530 508L1920 508" fill="none" stroke="#bd543b" stroke-width="8" stroke-dasharray="18 16"/>
<g transform="translate(1440 588) rotate(-16)">
<path d="M-325 -50H280V344H-325Z" fill="#081630"/>
<path d="M-340 -72H265V320H-340Z" fill="#dfceb0"/>
<path d="M-340 320L-36 94L265 320Z" fill="#f8ebd1"/>
<path d="M-340 -72L-36 150L265 -72Z" fill="#fff4db"/>
<path d="M-98 76H26V200H-98Z" fill="#cb402f"/>
<path d="M-81 92H9V183H-81Z" stroke="#9c3227" stroke-width="9" fill="none"/>
</g>
<path d="M1044 379L1531 277L1692 391L1450 348Z" fill="#f1d9ab"/>
<path d="M1531 277L1300 74L1407 315L1692 391Z" fill="#fff3d7"/>
<path d="M1692 391L1608 321L1610 363Z" fill="#cb402f"/>
<circle cx="1581" cy="325" r="10" fill="#162443"/>
<text x="118" y="219" font-size="58" fill="#f59b6a">一封请示，该寄给谁？</text>
<text x="100" y="478" fill="#fff1cf" font-weight="bold" font-size="{size}">{escape(title[:cut])}</text>
<text x="100" y="690" fill="#fff1cf" font-weight="bold" font-size="{size}">{escape(title[cut:])}</text>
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
