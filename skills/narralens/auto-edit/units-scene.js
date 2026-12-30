// One continuous sheet. A relative change stays on the margin while the
// assumed duration is measured, torn and folded. No data supplied by the artwork.
function unitsData(lines){
  const num=s=>{
    if(/^\d{1,2}$/.test(s))return Number(s);
    const n=x=>'零一二三四五六七八九'.indexOf(x);
    if(s.length===1&&n(s)>=0)return n(s);
    if(!/^[一二三四五六七八九]?十[一二三四五六七八九]?$/.test(s))return NaN;
    const [a,b]=s.split('十');return (a?n(a):1)*10+(b?n(b):0);
  };
  const quality=lines[1]?.match(/^百分之(.{1,3})，(?:说的是|指的是|是)(?:实验里|实验中)?质量评分的变化[。.]?$/u);
  const example=lines[2]?.match(/^(.{1,3})分钟，(?:是咱们拿|是拿|是用)(半小时|.{1,3}分钟)，(?:自己)?算出来的[。.]?$/u);
  const math=lines[3]?.match(/^(.{1,3})分钟的(.{1,2})成是(.{1,3})分钟，(?:减掉它，)?还剩(.{1,3}?)[。.]?$/u);
  const [base,rate,saved,left]=(math?.slice(1)??[]).map(num);
  if(rate<2||rate>7||lines.length!==6||![lines[0],lines[5]].every(s=>s.includes(quality?.[1]))||!quality||!example||!math||!(base>saved&&saved>0&&
      rate*base===saved*10&&base-saved===left&&num(quality[1])===left&&
      num(example[1])===left&&(example[2]==='半小时'?30:num(example[2].slice(0,-2)))===base))
    throw Error('单位对照需核对实验百分比、假设基数和减法');
  return {base,rate,saved,left};
}
if(typeof window==='undefined')globalThis.parseUnits=unitsData;
else window.mountUnitsScene=function(root,lines,durations){
  const {base,rate,saved,left}=unitsData(lines);
  const canvas=document.createElement('canvas');
  canvas.width=1920;canvas.height=1080;
  const c=canvas.getContext('2d');
  canvas.dataset.equation=[base,rate,saved,left].join(',');
  root.replaceChildren(canvas);
  const ink='#102f32',pine='#164649',gold='#ffbf53',paper='#fff0ce',red='#b33723',mint='#99c7b9';
  const smooth=t=>{t=Math.min(1,Math.max(0,t));return t*t*(3-2*t)};
  function rect(x,y,w,h,color){c.fillStyle=color;c.fillRect(x,y,w,h)}
  function label(s,x,y,size,color,weight=700,align='left'){
    c.font=weight+' '+size+'px "Noto Sans CJK SC","Microsoft YaHei",sans-serif';
    c.fillStyle=color;c.textAlign=align;c.fillText(s,x,y);
  }
  function turn(x,y,r,fn){c.save();c.translate(x,y);c.rotate(r);fn();c.restore()}
  const grain=document.createElement('canvas');grain.width=grain.height=180;
  const g=grain.getContext('2d');
  for(let i=0;i<5000;i++){
    g.fillStyle=i%2?'#ffffff14':'#00000019';
    g.fillRect((i*37)%179,(i*97)%173,1+i%3,1);
  }
  const texture=c.createPattern(grain,'repeat');
  function seek(t){
    let i=0;
    while(i<lines.length-1&&t>=durations[i])t-=durations[i++];
    const u=Math.min(1,Math.max(0,t/durations[i]));
    const phase=(k,d=0,l=.65)=>smooth((i-k+u-d)/l);
    const reveal=phase(1),measure=phase(2),tear=phase(3,.05,.5),stamp=phase(5,.17,.15);
    rect(0,0,1920,1080,ink);
    c.save();c.beginPath();c.rect(0,0,1920,858);c.clip();
    rect(0,0,1920,858,pine);
    turn(14-150*measure,80,-.21,()=>{
      for(let j=0;j<13;j++)rect(-400,j*100,2700,36,'#11242629');
    });
    const split=left/base*1080;
    turn(220-112*measure,142+70*measure+130*(1-phase(0,0,.8)),-.045+.03*measure,()=>{
      rect(18,22,600,550,'#071e2280');rect(0,0,600,550,paper);
      label('实 验 记 录',50,86,40,ink);
      rect(50,122,495,4,ink);
      label(String(left),40,374,245,ink,900);
      if(i>=1){
        c.globalAlpha=reveal;label('%',362,367,126,red);
        label('质量评分变化',52,476,52,ink);c.globalAlpha=1;
        rect(50,499,480*phase(1,.42,.55),7,red);
      }
    });
    turn(1060-250*measure,134,.045*(1-measure),()=>{
      label(i<2?'':'假 设 演 算',0,62,44,gold);
      label(i===4?'？':String(left),-9,322,235,paper,900);
      if(i<2){label('？',350,319,105,mint);return}
      label('分钟',324,315,91,gold);
      if(i===4){label('换一份稿子，重新计时',0,461,64,paper);return}
      label('假设原本要写 '+base+' 分钟',0,421,48,paper);
    });
    if(i>=2&&i!==4){
      const width=1080;
      c.save();c.translate(787,623);
      c.beginPath();c.rect(-15,-160,(width+70)*measure,390);c.clip();
      function ruler(start,end,color){
        rect(start,0,end-start,106,color);
        for(let j=0;j<=base;j++){
          const x=j/base*width;
          if(x>=start&&x<end)rect(x,0,3,j%5?18:34,ink);
        }
      }
      ruler(0,split,paper);
      if(i===3)label('节省 '+rate*10+'%',split+10,-25,44,gold);
      if(i>=3)label('还剩 '+left+' 分钟',split/2,88,44,ink,700,'center');
      turn(20*tear,tear*49,.043*tear,()=>{
        ruler(split,width,gold);
        if(i>=3)label('省下 '+saved+' 分钟',(split+width)/2,85,40,ink,700,'center');
      });
      c.restore();

      if(i===5){
        turn(1330,228,-.15,()=>{
          c.globalAlpha=stamp;c.scale(1.15-.15*stamp,1.15-.15*stamp);
          rect(-24,-91,587,140,paper);c.strokeStyle=red;c.lineWidth=6;
          c.strokeRect(-12,-79,563,116);label('举例，非交稿期限',7,0,61,red);
        });
      }
    }
    rect(0,0,1920,858,texture);c.restore();
    const chars=Array.from(lines[i]),n=chars.length>27?Math.ceil(chars.length/2):Math.max(1,chars.length);
    for(let j=0;j<chars.length;j+=n)label(chars.slice(j,j+n).join(''),960,
      chars.length>27?950+69*j/n:994,60,paper,500,'center');
    canvas.dataset.stage=['question','experiment','example','subtraction','reset','limit'][i];
  }
  seek(0);return {seek};
};
