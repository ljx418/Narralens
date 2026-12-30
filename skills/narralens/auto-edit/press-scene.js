// Editorial tabletop. All poses are derived from the chapter clock, including reverse seeks.
window.mountPressScene = function (root, lines, durations) {
  const canvas = document.createElement('canvas');
  canvas.width=1920; canvas.height=1080;
  root.replaceChildren(canvas);
  const c=canvas.getContext('2d'), ink='#122b30', dark='#0a2026', cream='#f8eccf',
    gold='#ffbc56', red='#cd492e', mint='#91b9a9';
  const grain=document.createElement('canvas');
  grain.width=grain.height=256;
  const g=grain.getContext('2d'), pixels=g.createImageData(256,256);
  let seed=371;
  for(let i=0;i<pixels.data.length;i+=4){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    pixels.data.fill(seed>>>24,i,i+3);pixels.data[i+3]=28;
  }
  g.putImageData(pixels,0,0);
  const texture=c.createPattern(grain,'repeat');
  const clamp=x=>Math.min(1,Math.max(0,x));
  const ease=x=>clamp(x)**2*(3-2*clamp(x));
  function at(x,y,r,fn){
    c.save(); c.translate(x,y); c.rotate(r); fn(); c.restore();
  }
  function box(x,y,w,h,color,r=0){
    c.fillStyle=color;c.beginPath();c.roundRect(x,y,w,h,r);c.fill();
  }
  function dot(x,y,r,color){
    c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=color;c.fill();
  }
  function shape(d,color){c.fillStyle=color;c.fill(new Path2D(d));}
  function text(s,x,y,size,color,align='left',weight=600){
    c.fillStyle=color;c.font=weight+' '+size+'px "Noto Sans CJK SC","Microsoft YaHei",sans-serif';
    c.textAlign=align;c.fillText(s,x,y);
  }
  const ends=[]; let total=0;
  for(const d of durations)ends.push(total+=d);
  // Match an actual readiness statement. Avoid turning a negative or a question into delivery.
  const positive=s=>!/[没未不无]|[？?]|是否|可能没/.test(s.split('，')[0]);
  const received=lines.findIndex(s=>positive(s)&&/收到|送达|整稿到了|稿子到了|今天.{1,10}就到/.test(s)&&!/原本|往常/.test(s));
  const done=lines.findIndex((s,i)=>i>=received&&received>=0&&positive(s)&&/排完|排好了|排好版/.test(s)&&!/[没未不].{0,3}排完/.test(s));
  const bag=lines.findIndex((s,i)=>i>=done&&done>=0&&/收包|楼下赶车|拎包/.test(s));
  const old=lines.findIndex(s=>/^(原本|往常)/.test(s)&&positive(s)&&/稿子才到|收稿/.test(s));
  function number(s){
    if(!s)return 0;
    if(/^\d+$/.test(s))return Number(s);
    const digit=x=>'零一二三四五六七八九'.indexOf(x);
    if(s.length===1&&s!=='十')return digit(s);
    if(!/^[一二三四五]?十[一二三四五六七八九]?$/.test(s))return NaN;
    const [a,b]=s.split('十');
    return (a?digit(a):1)*10+(b?digit(b):0);
  }
  // Afternoon exercise. Only derive clock labels when the manuscript
  // explicitly gives two arrivals and one unbroken layout interval.
  function clock(s){
    const m=s?.match(/^(?:原本|往常|今天)([一二三四五六七八九十0-9]+)点([一二三四五六七八九十0-9]*)(?:整|分)?(?:稿子才到|就到|收稿|收到)/);
    if(!m)return NaN;
    const h=number(m[1]),min=number(m[2]);
    return h>=1&&h<=11&&min<60?(h+12)*60+min:NaN;
  }
  const then=clock(lines[old]), now=clock(lines[received]);
  const match=lines[done]?.match(/(?:你的|还是排了)([一二三四五六七八九十0-9]+)分钟，刚好够我把这一页排完/);
  const cost=match&&number(match[1]);
  const example=old>=0 && old<received && done>received && then-now===cost &&
    cost>0&&then+cost<1440&&/假设我手上正好没别的活/.test(lines[received]);
  const hour=n=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
  const step=(i,k,u)=>i<0?0:clamp(k-i+u);
  function newspaper(fill,turn,flash){
    box(-14,15,756,690,'#06192288');
    box(-6,6,756,690,'#b5aa94');
    box(0,0,756,690,cream);
    box(34,30,688,4,ink);
    text('晚 刊',36,116,76,ink);
    text('E V E N I N G    E D I T I O N',707,108,23,ink,'right');
    box(34,139,688,8,ink);
    // Printed sunset and rail viaduct, with the same city colours as the next scene.
    box(36,168,205,236,'#e29965');
    dot(173,234,41,'#ffe599');
    for(let i=0;i<10;i++)box(36+20*i,316-i*7%44,19,88+i*7%44,'#92504a');
    box(36,342,205,62,ink);
    for(let i=0;i<4;i++)box(44+i*49,350,37,39,'#da905b',[20,20,0,0]);
    box(48,313,180,23,cream,6);
    for(let i=0;i<10;i++)box(55+i*17,318,11,9,ink);
    for(let i=0;i<12;i++)box(36,426+i*17,i%5===4?119:203,7,'#655d4c');
    box(260,168,2,466,'#907e62');
    c.save();
    if(fill<.98){
      c.setLineDash([14,10]);c.strokeStyle=red;c.lineWidth=3;
      c.strokeRect(284,171,432,458);c.setLineDash([]);
      text('等 稿',500,413,51,red,'center');
      if(flash>0)box(285,172+flash*430,430,4,red);
    }
    if(fill>0){
      c.beginPath();c.rect(277,161,450,480*fill);c.clip();
      box(278,162,448,480,cream);
      box(286,172,94,14,red);
      text('城市来信',286,260,67,ink);
      for(let col=0;col<2;col++)for(let j=0;j<17;j++){
        const width=j%6===5?125:196;
        box(286+col*221,294+j*(21-turn*1.4),width,8,ink);
      }
    }
    c.restore();
    box(34,653,688,2,ink);
  }
  function seek(seconds){
    const t=Math.min(total,Math.max(0,seconds));
    let k=ends.findIndex(n=>n>t);if(k<0)k=lines.length-1;
    const u=(t-(ends[k-1]||0))/durations[k];
    const delivery=step(received,k,u), layout=step(done,k,u);
    const arrive=ease((delivery-.09)/.66), close=ease((step(bag,k,u)-.18)/.59);
    const fill=ease(layout*1.42), wait=k===1&&k<received;
    const focus=ease((k+u-.14)*.95)-ease((k+u-1.76)*2);
    canvas.dataset.pose=close>.5?'packed':fill>=1?'set':fill>0?'typesetting':arrive>=1?'received':'waiting';
    c.save();c.beginPath();c.rect(0,0,1920,858);c.clip();
    box(0,0,1920,858,ink);
    for(let i=0;i<14;i++)box(0,46+i*64,1920,2,'#49737735');
    const lamp=c.createRadialGradient(1310,150,50,1310,150,1180);
    lamp.addColorStop(0,'#ffc269a6');lamp.addColorStop(1,'#9e7f3300');box(0,0,1920,858,lamp);
    // Cast shadow of blinds.
    at(0,0,-.31,()=>{for(let i=0;i<16;i++)box(-400,116*i,2800,35,'#09161c33');});
    at(1090-focus*266,75-focus*21,-.065+.055*fill,()=>{
      c.scale(1+.19*focus,1+.19*focus);
      newspaper(fill,ease((layout-.74)*5),wait?(u*2)%1:0);
    });
    at(1880,245+80*layout,.04,()=>{
      box(0,0,25,416,gold);box(0,0,8,416,'#db852e');box(0,0,25,44,red);
      shape('M0 416L25 416L13 467Z',cream);shape('M9 451L17 451L13 467Z',dark);
    });
    at(120,95,0,()=>{
      text('情 景 演 绎',0,0,31,mint);
      box(0,42,66,8,gold);
      text('排版的人',0,163,98,cream);
      canvas.dataset.clock='';
      if(example&&k>=old){
        canvas.dataset.clock=hour(then);
        const compare=arrive>.54;
        text('原本收稿',0,257,34,mint);
        text(hour(then),0,361,99,compare?mint:cream);
        if(compare){
          canvas.dataset.clock+=' '+hour(now);
          text('这次收稿',360,257,34,gold);
          text(hour(now),360,361,99,gold);
        }
        if(layout>.75){
          canvas.dataset.clock+=' '+hour(then+cost)+' '+hour(now+cost);
          text('同样排了 '+cost+' 分钟',0,453,42,cream);
          text(hour(then+cost),0,544,75,mint);text(hour(now+cost),360,544,75,gold);
          text('完工',646,539,36,cream);
        }
      }else{
        text(arrive===1?'稿子到了':'等一篇稿',2,260,49,gold);
      }
    });
    if(delivery>0&&layout<.45){
      at(-370+arrive*1260,630-120*Math.sin(arrive*Math.PI)+ease(layout*2.3)*480,-.3+arrive*.44,()=>{
        box(-175,-96,350,208,dark,5);box(-175,-106,350,208,cream,5);
        shape('M-175 -106L0 38L175 -106Z','#dfbd88');
        dot(0,20,29,red);
      });
    }
    at(282-700*close,892-120*Math.sin(close*Math.PI),-.12-.45*close,()=>{
      box(-92,-182,184,112,'#82452e',35);box(-72,-158,144,97,dark,20);
      box(-315,-109,630,260,'#43221f',32);box(-315,-109,630,121,'#ab5336',30);
      box(-44,-41,88,66,gold,9);box(-22,-20,44,12,'#743723');
    });
    box(0,0,1920,858,texture);
    c.restore();
    box(0,858,1920,222,dark);
    const line=Array.from(lines[k]);
    const split=line.length>27?Math.ceil(line.length/2):Math.max(1,line.length);
    for(let i=0;i<line.length;i+=split)text(line.slice(i,i+split).join(''),960,
      line.length>27?950+69*i/split:994,60,cream,'center',500);
  }
  seek(0);return {seek};
};
