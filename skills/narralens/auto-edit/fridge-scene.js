// A domestic ledger. The envelope represents one event, never a measured quantity.
function ledgerBeats(lines) {
  const words=lines.join('');
  const compare=/三张纸/.test(words)&&/一周/.test(words)&&/一个月/.test(words)&&/稿/.test(words);
  const outside=/没填进|没有登记/.test(words)&&/一样|不变/.test(words)&&/晚上/.test(words);
  const inside=/一分不少|全部登记/.test(words)&&/少下来|减少/.test(words)&&/要是|假如/.test(words);
  if([compare,outside,inside].filter(Boolean).length!==1)throw Error('需要明确比较口径或登记假设');
  const beats=compare?
    [/冰箱/,/稿/,/一周/,/一个月/,/没法|不能/,/同一个人/]:
    outside?[/每月/,/带回家/,/没填进|没有登记/,/白天/,/清闲/,/一样|不变/]:
    [/决定|假设/,/外头|表外/,/一分不少|全部登记/,/班里|白天/,/少下来|减少/,/可能|不能/];
  if(lines.length!==beats.length||!beats.every((b,i)=>b.test(lines[i])))throw Error('顺序与演绎不匹配');
  return compare?'compare':outside?'outside':'inside';
}
if(typeof window==='undefined')globalThis.ledgerBeats=ledgerBeats;
else window.mountFridgeScene=function(root,lines,durations){
  const story=ledgerBeats(lines);
  const canvas=document.createElement('canvas');
  canvas.width=1920;canvas.height=1080;root.replaceChildren(canvas);
  const c=canvas.getContext('2d'),ink='#142d36',jade='#185450',mint='#92c4af',
    cream='#ffefcd',sun='#ffc551',red='#be442d',night='#18283f';
  const ease=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t)};
  const rect=(x,y,w,h,col,r=0)=>{c.fillStyle=col;c.beginPath();c.roundRect(x,y,w,h,r);c.fill()};
  const disc=(x,y,r,col)=>{c.fillStyle=col;c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()};
  const shape=(col,...xy)=>{c.fillStyle=col;c.beginPath();for(let i=0;i<xy.length;i+=2)c.lineTo(xy[i],xy[i+1]);c.closePath();c.fill()};
  function type(s,x,y,n,col=ink){
    c.fillStyle=col;c.textAlign='center';c.font='700 '+n+'px "Noto Sans CJK SC","Microsoft YaHei",sans-serif';
    c.fillText(s,x,y);
  }
  function magnet(x,y,col){
    disc(x+7,y+12,35,'#13222c55');disc(x,y,35,ink);disc(x,y-7,34,col);
    disc(x-11,y-17,7,'#fff9dcaa');
  }
  function envelope(x,y,k,angle){
    c.save();c.translate(x,y);c.rotate(angle);c.scale(k,k);
    rect(-94,-56,208,131,'#16213144',6);rect(-104,-66,208,132,red,5);
    shape('#f47749',-104,66,0,-11,104,66);
    shape('#853329',-104,-60,0,26,104,-60);
    shape('#f99056',-104,-66,0,12,104,-66);disc(0,10,13,sun);c.restore();
  }
  function backdrop(day){
    rect(0,0,1920,1080,ink);
    rect(0,0,1920,856,night);
    c.save();c.globalAlpha=day;rect(0,0,1920,856,'#f1a976');disc(1685,250,98,cream);c.restore();
    if(day<1){c.save();c.globalAlpha=1-day;disc(1692,205,75,sun);disc(1724,174,73,night);c.restore()}
    for(let j=0;j<9;j++){
      const y=480+(j*127)%212;
      rect(1410+j*72,y,70,856-y,ink);
      for(let i=0;i<4;i++)rect(1420+j*72,y+23+39*i,18,21,i===j%4?sun:jade);
    }
    rect(100,30,1360,922,'#0b272b',70);rect(82,24,1348,903,jade,66);
    rect(94,32,1323,780,'#347771',63);rect(94,798,1323,16,ink);
    shape('#fff1ba12',170,35,930,35,440,796,94,796,94,154);
    rect(134,267,55,378,ink,26);rect(124,249,50,380,cream,23);
    rect(130,252,13,351,'#fff',7);
    rect(0,855,1920,225,ink);
  }
  function note(j,x,y,tilt,k){
    c.save();c.translate(x,y);c.rotate(tilt);
    rect(-159,-181,342,405,'#122b3455');rect(-171,-199,342,405,[cream,'#ffda89','#c9e6ce'][j]);
    shape('#0d37351f',99,206,171,131,171,206);
    type(['一份稿','一周','一个月'][j],0,-72,57);
    if(!j){
      rect(-100,-31,200,159,'#fff9e6');
      for(let i=0;i<4;i++)rect(-72,-6+i*29,(i===3?82:146)*ease(4*k-i*.55),9,ink);
    }else if(j===1){
      envelope(0,46,.82,-.12*k);
    }else{
      for(let i=0;i<28;i++)rect(-119+35*(i%7),-30+Math.floor(i/7)*38,27,29,i<28*k?jade:'#a3c7ac',3);
    }
    magnet(0,-184,[red,mint,sun][j]);c.restore();
  }
  function compare(i,u){
    backdrop(.91);
    const k=ease(u*1.35);
    for(let j=0;j<3;j++){
      if(i===0){
        const v=ease((u-j*.18)*2);
        magnet(430+380*j,420-550*(1-v),[red,mint,sun][j]);
        continue;
      }
      if(i<j+1){magnet(430+380*j,420,[red,mint,sun][j]);continue}
      const v=i===j+1?ease(u*3):1;
      const focus=i===j+1;
      c.save();c.globalAlpha=i>0&&i<4&&!focus ? .52 : 1;
      note(j,435+381*j,406-750*(1-v)+(focus?-45*Math.sin(Math.PI*u):0),
           [.09,-.07,.046][j]+(1-v)*.36,focus?k:1);c.restore();
    }
    if(i===4){
      for(const x of [624,1004]){
        disc(x,407,40,ink);rect(x-23,401,46,12,cream);
        c.save();c.translate(x,407);c.rotate(-.85);rect(-55,-6,110*k,12,'#ff6747');c.restore();
      }
    }
    if(i===5){
      const y=867-178*k;
      disc(802,y,99,ink);disc(802,y+14,84,'#bb6b46');
      shape(ink,714,y-38,795,y-102,890,y-41,865,y+47,832,y-14,760,y+18);
      rect(639,y+68,326,195,red,77);
    }
  }
  function ledger(i,u){
    const inside=story==='inside',k=ease(u*1.42-.1);
    const nightfall=inside?(i===3?k:i>3?1:0):(i===1?1-k:i===3?k:i>3||!i?1:0);
    // Punch in on the registration boundary, pull out for the evening.
    const zoom=inside?[.13,.35,.35,.15,.26,0]:[.08,0,.34,.14,0,.12];
    const z=zoom[i]+(i===5?0:1)*.055*ease(u);
    const pivot=i===1||i===2?1150:775;
    c.translate(pivot,465);c.scale(1+z,1+z);c.translate(-pivot,-465);
    backdrop(nightfall);
    const entered=inside&&(i===2?k:i>2?1:0);
    const moved=i===3?k:i>3?1:0;
    const reduced=inside&&(i===4?k:i>4?1:0);
    rect(301,122,827,587,'#112d3566');rect(281,105,827,587,cream);
    magnet(362,118,red);magnet(1010,118,sun);
    type('月工时表',694,232,63);
    for(let r=0;r<4;r++){
      rect(357,281+r*71,675,54,'#e4d3ad');
      rect(357,281+r*71,474,54,jade);
    }
    if(i===0&&!inside){
      for(let j=0;j<4;j++)rect(357+474*ease(u*5-j),281+j*71,474*(1-ease(u*5-j)),54,'#e4d3ad');
    }
    if((inside&&i===1)||(!inside&&i===2)){
      c.save();c.setLineDash([13,11]);c.strokeStyle=red;c.lineWidth=7;
      c.beginPath();c.moveTo(1070,226);c.lineTo(1070,226+404*ease(u*1.4));c.stroke();c.restore();
    }
    if(entered)rect(831,494,182*entered*(1-reduced),54,red);
    const x=inside?1267-345*entered-254*moved:!i?1267:i===1?657+610*k:1267-607*moved;
    const y=inside?515:!i?480:i===1?430+85*k:515-75*moved;
    if(inside||i>0)envelope(x,y,.86-.33*(entered||moved),.15*(1-moved));
    if(i===5||(!inside&&i===2)||inside&&i===1)
      type(i===5?(inside?'一种可能':'登记时长不变'):'未计入',694,645,47,red);
    if(inside&&i===4)type('少了晚间那段',694,645,45,red);
    if(!inside&&i===4){
      const y=730-90*k;
      rect(1190,y,180,133,cream,22);rect(1220,y+12,120,16,'#884325',8);
      for(let j=0;j<3;j++)for(let l=0;l<7;l++)disc(1242+j*41+8*Math.sin(l+5*u),y-17-l*17,10-l,'#fff3d97a');
    }
  }
  return {seek(t){
    let i=0;t=Math.max(0,t);
    while(i<lines.length-1&&t>=durations[i])t-=durations[i++];
    const u=Math.min(1,t/durations[i]);
    c.save();c.beginPath();c.rect(0,0,1920,855);c.clip();
    if(story==='compare')compare(i,u);else ledger(i,u);
    c.restore();rect(0,855,1920,225,ink);
    rect(1530,44,308,85,ink,42);type(story==='compare'?'口径示意':'假设情景',1684,106,42,cream);
    const line=Array.from(lines[i]),n=line.length>32?Math.ceil(line.length/2):line.length;
    for(let j=0;j<line.length;j+=n)type(line.slice(j,j+n).join(''),960,line.length>32?942+66*j/n:979,51,cream);
    canvas.dataset.beat=story+'-'+i;
  }};
};
