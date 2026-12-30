// The departing train is a metaphor. Only the narration carries factual labels.
window.mountCommuteScene = function mountCommuteScene(root, lines, durations) {
  const ns = 'http://www.w3.org/2000/svg';
  function node(parent, name, attrs) {
    const n = document.createElementNS(ns, name);
    for (const [k,v] of Object.entries(attrs)) n.setAttribute(k, v);
    parent.appendChild(n);
    return n;
  }
  const ink='#11263a', dark='#091c30', sea='#31596a', gold='#ffcf79', paper='#fff0ca', red='#da5534';
  const svg=node(root,'svg',{viewBox:'0 0 1920 1080',width:1920,height:1080});
  const rect=(g,x,y,width,height,fill,rx=0)=>node(g,'rect',{x,y,width,height,fill,rx});
  const path=(g,d,fill)=>node(g,'path',{d,fill});
  const circle=(g,cx,cy,r,fill)=>node(g,'circle',{cx,cy,r,fill});
  const group=g=>node(g,'g',{});
  // Only literal, ongoing weather cues carry through a continuous scene.
  const wet=lines.some(line=>/等雨小|雨什么时候才停|雨还在下|雨越下越大|窗外下着雨/.test(line))
    && !lines.some(line=>/雨停了|雨过天晴|没下雨|雨已经停/.test(line));
  const drops=[];
  const grad=node(svg,'linearGradient',{id:'evening',x2:0,y2:1});
  for(const [offset,color] of wet ? [[0,'#122439'],[.54,'#355470'],[.86,'#789299']] : [[0,'#647985'],[.52,'#e89769'],[.86,gold]])node(grad,'stop',{offset,'stop-color':color});
  rect(svg,0,0,1920,1080,'url(#evening)');
  if(!wet) circle(svg,1410,354,156,'#ffe5a1');
  const city=group(svg);
  for(let i=0;i<24;i++){
    const x=i*94, h=88+(i*83)%237;
    rect(city,x,660-h,92, h, wet?(i%3===0?'#21374a':'#354257'):i%3===0?'#896768':'#a87465');
    for(let j=0;j<4;j++)rect(city,x+13+j*17,674-h,9,18,j===i%4?gold:'#735965');
    rect(city,x+40,608-h,2,53,'#825c5a');
  }
  const birds=group(svg);
  if(!wet)for(let i=0;i<5;i++)path(birds,'M0 6 Q8 -3 16 4 Q23 -4 33 3 Q23 1 16 10 Q8 2 0 6',ink)
    .setAttribute('transform','translate('+(i*51)+' '+(i%3*15)+')');
  rect(svg,0,608,1920,250,sea);
  const train=group(svg);
  for(let i=0;i<3;i++){
    const x=i*542;
    rect(train,x+41,595,51,51,ink,22);rect(train,x+425,595,51,51,ink,22);
    rect(train,x,470,536,146,paper,20);rect(train,x,569,536,18,red);
    for(let j=0;j<8;j++){
      rect(train,x+14+j*64,491,57,61,ink,7);
      if((i+j)%3===1)rect(train,x+18+j*64,495,49,53,gold,5);
      else circle(train,x+31+j*64,540,12,sea);
    }
    rect(train,x+264,488,5,124,sea);
  }
  for(const y of [623,643,683])rect(svg,0,y,1920,10,ink);
  for(let i=0;i<7;i++)path(svg,'M0 0 H25 L125 100 H101Z',ink).setAttribute('transform','translate('+i*309+' 640)');
  if(wet){
    const rain=group(svg);
    rain.setAttribute('data-weather','rain');
    for(let i=0;i<112;i++){
      const x=250+(i*733)%1640;
      const near=i%4===0;
      const drop=node(rain,'path',{d:near?'M0 0 l-12 52':'M0 0 l-6 24',
        stroke:near?'#c5e7ff':'#a5c9e1','stroke-width':near?4:2,opacity:near ? .55 : .42});
      drops.push({drop,x,phase:i*193,speed:near?680:420});
    }
  }
  rect(svg,0,0,246,885,dark);rect(svg,1842,0,78,860,ink);
  rect(svg,240,0,20,840,ink);rect(svg,1012,0,24,840,ink);
  rect(svg,0,0,1920,47,ink);
  for(let i=0;i<4;i++)rect(svg,0,50+i*23,1920,7,sea);
  const desk=group(svg);
  rect(desk,0,730,1920,350,dark);
  path(desk,'M270 730 H1842 L1480 842 H0Z','#95504a');
  path(desk,'M1012 730 H1036 L740 842 H688Z',ink);
  path(desk,'M900 748 L1110 657 H1450 L1260 748Z',dark);
  path(desk,'M1095 695 L1175 407 H1518 L1450 695Z',ink);
  path(desk,'M1118 680 L1190 423 H1499 L1435 680Z',sea);
  const letter=group(desk);
  path(letter,'M1210 590 L1247 482 H1435 L1407 590Z',paper);
  path(letter,'M1247 482 L1322 552 L1435 482Z',red);
  path(letter,'M1247 482 L1324 538 L1435 482Z',gold);
  for(let j=0;j<3;j++)for(let i=0;i<9;i++)
    path(desk,'M0 0 H22 L14 8 H-8Z','#8e9d92').setAttribute('transform','translate('+(1010+i*29-j*14)+' '+(704+j*12)+')');
  rect(desk,1585,613,95,134,paper,15);rect(desk,1585,642,95,50,red);
  node(desk,'ellipse',{cx:1684,cy:675,rx:31,ry:32,stroke:paper,'stroke-width':13,fill:'none'});
  const figure=group(svg);
  path(figure,'M267 854 Q245 621 350 460 L502 390 L654 429 Q762 507 774 732 L753 855Z',red);
  path(figure,'M352 452 L510 392 L648 425 L732 615 L680 577 L659 843 H277 L312 544Z','#953944');
  path(figure,'M469 429 L502 305 L627 320 L620 429 L553 518Z','#d99264');
  path(figure,'M464 214 Q575 130 644 240 L653 291 L680 327 L653 334 Q652 399 612 389 L520 361Z','#f4b476');
  path(figure,'M509 375 Q409 351 419 251 Q442 137 563 158 Q633 157 665 232 L566 260 L540 322 L505 315Z',ink);
  circle(figure,433,300,53,ink);circle(figure,538,308,20,'#eeab74');circle(figure,630,287,5,ink);
  path(figure,'M400 405 L487 361 L592 505 L458 489 L525 583 L380 479Z','#f48641');
  path(figure,'M598 505 L628 393 L705 448 L649 460 L684 502Z',gold);
  const arm=group(figure);
  path(arm,'M642 462 Q700 427 740 505 L792 628 L997 663 L975 731 L708 712 L601 541 Q585 492 642 462Z','#f16e39');
  path(arm,'M944 655 L1001 664 L982 735 L925 729Z','#a53838');
  path(arm,'M1000 674 Q1053 651 1125 695 L1121 705 L1056 694 L1086 712 L1071 719 L1027 707 L990 715Z','#ffc584');
  const ticket=group(svg);
  path(ticket,'M0 0 H280 V54 Q252 69 280 84 V138 H0 V84 Q28 69 0 54Z',gold);
  rect(ticket,24,27,230,7,ink);
  for(let i=0;i<18;i++)rect(ticket,30+i*9,82,2+i%4,36,ink);
  circle(ticket,226,89,21,red);
  // Keep handoff, platform and the ride on the same axis. Don't infer a boarding
  // from a missed train or from a question alone.
  const board=lines.findIndex(s=>/到.{0,2}站台/.test(s) && /赶上|上了车/.test(s) && !/没赶上|没能|错过/.test(s));
  const ride=lines.findIndex((s,i)=>i>board && /坐到窗边|坐在车上|坐上了车/.test(s));
  const route=board>=0 && ride>board;
  const transfer=lines.findIndex(s=>/接过去了|接手了/.test(s));
  const smooth=v=>{v=Math.min(1,Math.max(0,v));return v*v*(3-2*v)};
  function arrival(){
    const layer=group(svg);
    const label=(g,x,y,value,size,fill)=>node(g,'text',{x,y,fill,'font-size':size,
      'font-family':'Noto Sans CJK SC, Microsoft YaHei, sans-serif','font-weight':650}).textContent=value;
    const table=group(layer);
    rect(table,0,0,1920,850,'#934636');
    for(let i=0;i<14;i++)rect(table,0,53+i*68,1920,2,'#a85a41');
    path(table,'M0 0H980L290 850H0Z','#b86445');
    const sheet=group(table);
    rect(sheet,12,8,478,580,'#713834',6);rect(sheet,0,0,478,580,paper,6);
    rect(sheet,43,48,110,20,ink);
    for(let i=0;i<10;i++)rect(sheet,43,118+i*42,i%3===2?239:375,11,'#9d9a84');
    const circles=[2,8].map(n=>node(sheet,'ellipse',{cx:341,cy:123+n*42,rx:83,ry:25,fill:'none',
      stroke:red,'stroke-width':8,pathLength:1,'stroke-dasharray':1}));
    const pen=group(table);
    path(pen,'M0 0 L16 -44 L50 -21Z',ink);
    path(pen,'M16 -44 L163 -243 L197 -219 L50 -21Z',gold);
    const stub=ticket.cloneNode(true);table.appendChild(stub);
    const station=group(layer);
    rect(station,0,0,1920,850,'#325268');
    for(let i=0;i<20;i++){
      const y=157+(i*97)%193;
      rect(station,i*100,y,93,570,ink);
      for(let j=0;j<5;j++)rect(station,i*100+16+j%3*23,y+21+j*23,10,12,j%3?sea:gold);
    }
    const car=group(station);
    rect(car,0,205,2900,550,paper,26);rect(car,0,610,2900,60,red);
    for(const x of [32,386,1258,1610,1962,2314,2666]){
      rect(car,x,304,300,240,ink,28);
      rect(car,x+12,316,276,185,'#ffc274',20);
      path(car,'M'+(x+40)+' 530v-50q0-77 100-77t100 77v50Z',sea);
      circle(car,x+140,395,46,sea);
    }
    rect(car,769,250,425,500,dark,15);
    rect(car,781,264,401,388,gold,10);
    const rider=group(car);
    circle(rider,975,404,58,ink);
    path(rider,'M902 710L909 473Q974 410 1044 473L1060 710Z',red);
    path(rider,'M912 475L1004 698H1026L935 465Z',gold);
    const doors=[0,1].map(i=>{
      const g=group(car);rect(g,0,246,212,501,ink,7);rect(g,5,251,202,491,paper,6);
      rect(g,25,290,162,254,sea,17);rect(g,5,610,202,60,red);return g;
    });
    rect(station,0,741,1920,109,sea);
    for(let i=0;i<32;i++)rect(station,i*62,766,55,24,gold);
    rect(station,0,0,1920,130,dark);
    if(/五点五十九/.test(lines[board]))label(station,123,96,'17:59',80,gold);
    for(let i=0;i<3;i++)rect(station,590+i*456,45,350,12,paper);
    const cabin=group(layer);
    rect(cabin,0,0,1920,850,ink);
    rect(cabin,150,36,1620,742,dark,80);
    const mask=node(cabin,'clipPath',{id:'ride-window'});
    rect(mask,185,69,1550,677,dark,58);
    const glass=node(cabin,'g',{'clip-path':'url(#ride-window)'});
    rect(glass,180,60,1580,700,'#bd7256');
    circle(glass,1300,252,117,'#ffdf94');
    const blocks=[0,1].map(n=>{
      const g=group(glass);
      for(let i=0;i<43;i++){
        const y=269+n*157+(i*73)%159;
        rect(g,i*126,y,124,600,n?dark:'#664550');
        for(let j=0;j<4;j++)rect(g,i*126+13+j*26,y+22,14,19,(i+j)%3?gold:sea);
      }
      return g;
    });
    const posts=group(glass);
    for(let i=0;i<7;i++)rect(posts,i*740,35,40,750,ink);
    const portrait=figure.cloneNode(true);
    cabin.appendChild(portrait);
    portrait.lastChild.setAttribute('transform','rotate(35 652 492)');
    portrait.setAttribute('transform','translate(-110 54) scale(.95)');
    const reflection=sheet.cloneNode(true);
    glass.appendChild(reflection);
    reflection.setAttribute('transform','translate(910 170) rotate(8) scale(.74)');
    const pass=ticket.cloneNode(true);cabin.appendChild(pass);
    pass.setAttribute('transform','translate(786 700) rotate(-10) scale(.83)');
    const badge=group(layer);
    rect(badge,1740,36,125,57,dark,8);label(badge,1766,77,'演绎',35,paper);
    return (t,k,p)=>{
      const at=i=>i?ends[i-1]:0;
      const hand=transfer>=0&&transfer<board?smooth((t-at(transfer))/durations[transfer]*1.5-.35):0;
      table.style.display=k<board?'':'none';
      station.style.display=k>=board&&k<ride?'':'none';
      cabin.style.display=k>=ride?'':'none';
      layer.setAttribute('data-beat',k<board?'handoff':k<ride?'platform':'ride');
      sheet.setAttribute('transform','translate('+(640+575*hand)+' 120) rotate('+(-5+13*hand)+' 239 290)');
      circles.forEach((c,i)=>c.setAttribute('stroke-dashoffset',1-smooth(t*.7-i*1.4)));
      pen.setAttribute('transform','translate('+(1070+410*hand)+' '+(349+245*smooth(t-1.8))+')');
      stub.setAttribute('transform','translate('+(198-370*hand)+' 530) rotate(-12)');
      const u=Math.max(0,Math.min(1,(t-at(board))/(at(ride)-at(board))));
      rider.setAttribute('transform','translate('+(-366*(1-smooth(u*3)))+' 0)');
      doors.forEach((g,i)=>g.setAttribute('transform','translate('+(770+i*212+(i?1:-1)*211*(1-smooth((u-.38)*4)))+' 0)'));
      car.setAttribute('transform','translate('+(-700*Math.pow(Math.max(0,u-.68)/.32,2))+' 0)');
      const elapsed=Math.max(0,t-at(ride));
      blocks.forEach((g,i)=>g.setAttribute('transform','translate('+(-(elapsed*(i?124:49))%3150)+' 0)'));
      posts.setAttribute('transform','translate('+(-(elapsed*360)%740)+' 0)');
      reflection.setAttribute('opacity',/同事|接手|改完/.test(lines[k]) ? .51*Math.sin(Math.PI*p):0);
    };
  }
  // A sleeve reaching for a ticket and a timed draft belong to the hypothetical
  // commute only. Do not attach the example clock to measured results.
  const coat=group(svg);
  rect(coat,0,0,1920,850,'#713834');
  for(let i=0;i<12;i++)rect(coat,0,44+72*i,1920,3,'#914637');
  path(coat,'M0 0 H1700 L850 850 H0Z','#b15b46');
  const dial=group(coat);
  circle(dial,0,0,251,ink);circle(dial,0,0,224,paper);
  for(let n=0;n<12;n++)rect(dial,-6,-207,12,32,ink).setAttribute('transform','rotate('+n*30+')');
  path(dial,'M0 0 L31 119 M0 0 V165','none').setAttribute('style','stroke:#11263a;stroke-width:16;stroke-linecap:round');
  const seconds=rect(dial,-4,-170,8,207,red);
  circle(dial,0,0,18,red);
  const grab=group(coat),stub=ticket.cloneNode(true);grab.appendChild(stub);
  stub.setAttribute('transform','scale(1.7)');
  const sleeve=group(coat);
  path(sleeve,'M-980 38 L-142 -102 L-70 106 L-825 490Z',red);
  path(sleeve,'M-940 38 L-142 -102 L-107 -27 L-935 178Z','#ff9046');
  path(sleeve,'M-190 -94 L-97 -107 L-33 91 L-112 124Z','#953944');
  path(sleeve,'M-92 -88 Q-12 -158 98 -122 L190 -103 Q223 -80 188 -65 L80 -73 L217 -28 Q250 6 195 13 L86 -4 Q36 78 -44 64Z','#ffc584');
  const draft=group(svg);
  rect(draft,0,0,1920,850,ink);
  const page=group(draft);
  rect(page,0,0,674,584,paper,12);
  rect(page,56,62,234,28,sea);
  const strokes=Array.from({length:8},(_,i)=>rect(page,56,145+i*48,0,12,'#997c69',4));
  const timeBand=group(draft);
  node(timeBand,'text',{x:0,y:0,fill:paper,'font-size':68,'font-family':'Noto Sans CJK SC, sans-serif'}).textContent='假设用时';
  rect(timeBand,0,77,668,80,sea,12);
  const spent=rect(timeBand,0,77,668,80,gold,12);
  const minutes=node(timeBand,'text',{x:0,y:307,fill:gold,'font-size':100,'font-family':'Noto Sans CJK SC, sans-serif'});
  const journey=route?arrival():null;
  rect(svg,0,850,1920,230,dark);
  const caption=node(svg,'text',{'text-anchor':'middle',x:960,fill:paper,'font-size':74,'font-weight':500,
    'font-family':'Noto Sans CJK SC, Microsoft YaHei, sans-serif'});
  const ends=[];let total=0;
  for(const n of durations)ends.push(total+=n);
  return {seek(t){
    t=Math.max(0,Math.min(t,total));
    const k=ends.findIndex((end,i)=>end>t || i===ends.length-1), line=lines[k];
    const p=(t-(ends[k-1]||0))/durations[k];
    const u=Math.min(1,p*1.45), e=u*u*(3-2*u);
    const go=/车|赶上|出发|下班|车站/.test(line);
    const work=/稿|写|键盘|帮|顺手|任务|工作/.test(line);
    const move=(g,x,y)=>g.setAttribute('transform','translate('+x+' '+y+')');
    svg.replaceChildren(...svg.children);
    for(const {drop,x,phase,speed} of drops){
      const y=(phase+t*speed)%920-60;
      move(drop,x-y*.22,y);
    }
    move(birds,1230-t*12,174+12*Math.sin(t));
    move(train,go?1890-3570*(.25*e+.75*p):-1720,0);
    move(figure,work?-45+45*e:-115,work?0:11*Math.sin(p*3));
    arm.setAttribute('transform','rotate('+(work?15*(1-e)+.7*Math.sin(t*14):24)+' 652 492)');
    letter.setAttribute('opacity',work?Math.min(1,p*5):0);
    move(letter,0,40*(1-e));
    ticket.setAttribute('transform','translate('+(go?1200+75*e:1405)+' 735) rotate(-6) scale(.69)');
    const gettingReady=!journey && /五点半/.test(line) && /外套/.test(line);
    const writing=!journey && /假设/.test(line) && /十八分钟/.test(line) &&
      k>0 && /稿/.test(lines[k-1]) && /半小时/.test(lines[k-1]);
    coat.setAttribute('display',gettingReady?'inline':'none');
    draft.setAttribute('display',writing?'inline':'none');
    if(gettingReady){
      const reach=smooth((p-.13)/.47),lift=smooth((p-.61)/.35);
      dial.setAttribute('transform','translate(1460 371) rotate(0)');
      seconds.setAttribute('transform','rotate('+(112+p*34)+')');
      grab.setAttribute('transform','translate('+(605-410*lift)+' '+(327+211*lift)+') rotate('+(-12+23*lift)+')');
      move(sleeve,579-730*(1-reach)-410*lift,408+144*(1-reach)+211*lift);
    }
    if(writing){
      move(page,156,135-31*smooth(p));
      move(timeBand,1020,283);
      strokes.forEach((r,i)=>r.setAttribute('width',(i===7?348:561)*smooth(11*p-i)));
      spent.setAttribute('width',668*(1-.4*smooth((p-.32)/.43)));
      minutes.textContent=p<.32?'半小时':p>.75?'十八分钟':'';
    }
    if(journey)journey(t,k,p);
    caption.replaceChildren();
    const chars=Array.from(line);
    let split=chars.length;
    if(chars.length>20){
      const middle=chars.length/2;
      split=Math.ceil(middle);
      let cost=Infinity;
      for(let i=Math.max(1,chars.length-24);i<=Math.min(24,chars.length-1);i++){
        if(/[，、。！？；：”）]/.test(chars[i])||/[“（]/.test(chars[i-1]))continue;
        const penalty=Math.abs(i-middle)+(/[，。！？；：]/.test(chars[i-1])?0:5);
        if(penalty<cost){cost=penalty;split=i}
      }
    }
    const rows=[chars.slice(0,split),chars.slice(split)].filter(r=>r.length);
    const size=Math.min(74,Math.floor(1740/Math.max(...rows.map(r=>r.length))));
    caption.setAttribute('font-size',size);
    rows.forEach((r,i)=>{
      const span=node(caption,'tspan',{x:960,y:rows.length===1?990:940+i*90});
      span.textContent=r.join('');
    });
  }};
};
