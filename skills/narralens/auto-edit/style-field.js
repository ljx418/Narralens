// Transparent OpenFilm field notes. Each plate is a separate shot insert.
// Use the same palette and drawing primitives for the title and still cover.
function fieldPlate(c, profile, index, seconds, cover = false) {
  const { palette: [ink, paper, red, jade], layout } = profile.settings;
  const food = profile.motif === "fire";
  const editorial = layout === "prints";
  const t = cover ? 2 : seconds, clamp = x => Math.max(0, Math.min(x, 1));
  const ease = x => 1 - (1 - clamp(x)) ** 3;
  const enter = ease(t/.58), last = ease((4-t)/.52);
  const opacity = enter*last;
  c.save();
  c.clearRect(0,0,1280,720);
  c.globalAlpha = opacity;
  const g=c.createLinearGradient(0,720,0,310);
  g.addColorStop(0,ink+"dd"); g.addColorStop(1,ink+"00");
  c.fillStyle=g;c.fillRect(0,310,1280,410);
  function line(path,color,width=3,fill=false){
    c.lineCap="round";c.lineJoin="round";c.lineWidth=width;
    c.fillStyle=c.strokeStyle=color;
    const p=new Path2D(path);if(fill)c.fill(p);else c.stroke(p);
  }
  function circle(x,y,r,color){
    c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fillStyle=color;c.fill();
  }
  function text(s,x,y,pt,color,font="serif",weight=600){
    c.fillStyle=color;c.font=weight+" "+pt+"px "+font;c.fillText(s,x,y);
  }
  const title=profile.direction.title;
  const copy=index===0?title:profile.lines[index-1];
  if(!editorial){
    c.translate(83,608+18*(1-enter));
    text(copy,0,0,cover?98:54,paper,"Kai,serif");
    text(profile.kicker,3,-(cover?120:77),17,paper,"monospace",400);
    line("M3 22H"+(3+95*ease(t/1.3)),red,4);
    c.restore();return;
  }
  c.translate(-320*(1-enter)-180*(1-last),0);
  if(cover){c.translate(-20,-220);c.scale(1.38,1.38)}
  c.translate(0,436);c.rotate(-.029);
  const edge=index===0?602:500;
  const path="M-25 6 L"+edge+" 0 l-9 11 4 9 -8 11 5 7 -5 8 4 9 -10 19 6 15 -6 11 4 12 -7 19 3 7 -8 20 4 14 -6 17 4 8 -8 14 -740 -6Z";
  c.save();c.translate(4,6);line(path,ink+"66",1,true);c.restore();
  line(path,paper,1,true);
  c.save();c.clip(new Path2D(path));
  let seed=81;
  function rand(){seed=(seed*48271)%2147483647;return seed/2147483647}
  for(let i=0;i<3000;i++){c.fillStyle=ink+"19";c.fillRect(rand()*edge,rand()*215,rand()*3,1)}
  c.restore();
  text(profile.kicker+"    /    0"+(index+1),66,46,17,ink,"monospace");
  text(copy,59,128,index===0?68:53,ink,"Kai,serif");
  c.translate(65,171);
  c.save();c.beginPath();c.rect(-10,-39,510*ease((t-.21)/1.05),85);c.clip();
  line("M0 6q58 -10 118 -1t88 -2 q51 -16 110 3",red,4);
  c.translate(edge-292,0);
  if(food){
    line("M-11 19L177 -17",ink,4);
    for(let i=0;i<4;i++){
      c.translate(32,-6);
      line("M-7 -8l21 -3 3 20 -22 3Z",i%2?red:ink,2,true);
      line("M-2 -4l8 -1",paper,2);
      circle(6,-14-6*Math.sin(t*4+i),2.6,jade);
    }
  }else{
    circle(121,-8,19,red);
    line("M-18 10H12V-9H29V9H40V-20H51V-28H73V10H89V-4H104V10H130L143 0L167 10H205",ink,3);
    for(let j=0;j<4;j++)line("M49 "+(j*7-16)+"h15",ink,2);
    line("M133 17L197 14M150 23h35",jade,2);
  }
  c.restore();c.restore();c.restore();
}
