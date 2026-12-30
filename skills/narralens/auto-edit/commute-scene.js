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
  rect(svg,0,850,1920,230,dark);
  const caption=node(svg,'text',{'text-anchor':'middle',x:960,fill:paper,'font-size':50,
    'font-family':'Noto Sans CJK SC, Microsoft YaHei, sans-serif'});
  const ends=[];let total=0;
  for(const n of durations)ends.push(total+=n);
  return {seek(t){
    t=Math.max(0,Math.min(t,total));
    const k=ends.findIndex(e=>e>=t), line=lines[k];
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
    caption.replaceChildren();
    const chars=Array.from(line),split=chars.length>32?Math.ceil(chars.length/2):chars.length;
    for(let i=0;i<chars.length;i+=split){
      const span=node(caption,'tspan',{x:960,y:chars.length>32?945+65*i/split:978});
      span.textContent=chars.slice(i,i+split).join('');
    }
  }};
};
