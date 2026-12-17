// 原创中文知识图解：重写第二章与第五章两张图的 SVG 与揭示步。
// 只改 svg / output_sha256 / reveal_group_ids / reveal_steps；scene_id、来源、层、蒙版与时长保持不变。
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const sha=(x:string)=>createHash('sha256').update(x).digest('hex');
const ink='#102736',mint='#61e4c1',gold='#ffcc77',white='#f5f2e8',gray='#aec6d3';
const text=(x:number,y:number,t:string,size=40,color=white,anchor='start')=>
 `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="600" text-anchor="${anchor}">${t}</text>`;
const board=(title:string,sub:string)=>
 `<rect x="96" y="90" width="1728" height="770" rx="32" fill="${ink}"/>`+text(150,190,title,60)+text(152,250,sub,34,gray);
const step=(group_id:string|undefined,start:number,end:number,action:string)=>
 group_id===undefined?{action,end_frame:end,layer_id:'art',start_frame:start}:{action,end_frame:end,group_id,layer_id:'art',start_frame:start};
const polar=(cx:number,cy:number,r:number,deg:number):[number,number]=>{
 const a=deg*Math.PI/180;return [Math.round((cx+r*Math.cos(a))*10)/10,Math.round((cy+r*Math.sin(a))*10)/10];
};
const arrow=(x1:number,y1:number,x2:number,y2:number,color:string,dash='')=>{
 const [px,py]=polar(x2,y2,20,Math.atan2(y1-y2,x1-x2)*180/Math.PI);
 const [lx,ly]=polar(px,py,13,Math.atan2(y1-y2,x1-x2)*180/Math.PI+90);
 const [rx,ry]=polar(px,py,13,Math.atan2(y1-y2,x1-x2)*180/Math.PI-90);
 const dashAttr=dash?` stroke-dasharray="${dash}"`:'';
 return `<line x1="${x1}" y1="${y1}" x2="${px}" y2="${py}" stroke="${color}" stroke-width="3"${dashAttr}/>`+
  `<polyline points="${lx},${ly} ${x2},${y2} ${rx},${ry}" fill="none" stroke="${color}" stroke-width="3"${dashAttr}/>`;
};
const node=(x:number,y:number,w:number,h:number,label:string,color:string,dash='')=>
 `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="18" fill="none" stroke="${color}" stroke-width="3"${dash?` stroke-dasharray="${dash}"`:''}/>`+
  text(x+w/2,y+h/2+15,label,42,color==gold?gold:white,'middle');

function chapter2(){ // 货卖得多，技术就领先吗？ 612 帧
 const boxes:string[]=[];
 for(let r=0;r<3;r++)for(let c=0;c<4;c++){
  const x=180+c*128,y=380+r*96;
  boxes.push(`<rect x="${x}" y="${y}" width="120" height="88" rx="6" fill="none" stroke="${mint}" stroke-width="3"/>`+
   `<line x1="${x+60}" y1="${y}" x2="${x+60}" y2="${y+26}" stroke="${mint}" stroke-width="3"/>`);
 }
 const stack=boxes.join('')+
  `<rect x="168" y="676" width="528" height="20" rx="4" fill="none" stroke="${white}" stroke-width="3"/>`+
  `<line x1="200" y1="696" x2="200" y2="716" stroke="${white}" stroke-width="3"/><line x1="664" y1="696" x2="664" y2="716" stroke="${white}" stroke-width="3"/>`;
 const shipLabel=text(430,786,'交付规模示意',40,gray,'middle');
 const notEqual=text(890,420,'出货量',42,mint,'middle')+
  `<line x1="800" y1="480" x2="980" y2="480" stroke="${gold}" stroke-width="8"/><line x1="800" y1="540" x2="980" y2="540" stroke="${gold}" stroke-width="8"/>`+
  `<line x1="930" y1="455" x2="850" y2="565" stroke="${gold}" stroke-width="8"/>`+
  text(890,640,'技术全面领先',46,white,'middle');
 const centers=[1245,1400,1555,1710];
 const gear=(cx:number,cy:number)=>`<circle cx="${cx}" cy="${cy}" r="24" fill="none" stroke="${mint}" stroke-width="3"/>`+
  Array.from({length:8},(_,k)=>{const [a,b]=polar(cx,cy,28,k*45),[c,d]=polar(cx,cy,38,k*45);return `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="${mint}" stroke-width="3"/>`;}).join('');
 const compass=(cx:number,cy:number)=>`<line x1="${cx}" y1="${cy-28}" x2="${cx-22}" y2="${cy+28}" stroke="${mint}" stroke-width="3"/>`+
  `<line x1="${cx}" y1="${cy-28}" x2="${cx+22}" y2="${cy+28}" stroke="${mint}" stroke-width="3"/>`+
  `<circle cx="${cx}" cy="${cy-28}" r="6" fill="none" stroke="${mint}" stroke-width="3"/>`+
  `<line x1="${cx-34}" y1="${cy+28}" x2="${cx+34}" y2="${cy+28}" stroke="${mint}" stroke-width="3"/>`;
 const chip=(cx:number,cy:number)=>`<rect x="${cx-26}" y="${cy-26}" width="52" height="52" rx="6" fill="none" stroke="${mint}" stroke-width="3"/>`+
  `<rect x="${cx-12}" y="${cy-12}" width="24" height="24" rx="3" fill="none" stroke="${mint}" stroke-width="3"/>`+
  [-15,0,15].map(o=>`<line x1="${cx-36}" y1="${cy+o}" x2="${cx-26}" y2="${cy+o}" stroke="${mint}" stroke-width="3"/><line x1="${cx+26}" y1="${cy+o}" x2="${cx+36}" y2="${cy+o}" stroke="${mint}" stroke-width="3"/><line x1="${cx+o}" y1="${cy-36}" x2="${cx+o}" y2="${cy-26}" stroke="${mint}" stroke-width="3"/><line x1="${cx+o}" y1="${cy+26}" x2="${cx+o}" y2="${cy+36}" stroke="${mint}" stroke-width="3"/>`).join('');
 const app=(cx:number,cy:number)=>`<rect x="${cx-30}" y="${cy-24}" width="60" height="48" rx="8" fill="none" stroke="${mint}" stroke-width="3"/>`+
  `<line x1="${cx-30}" y1="${cy-10}" x2="${cx+30}" y2="${cy-10}" stroke="${mint}" stroke-width="3"/>`+
  `<rect x="${cx-20}" y="${cy-2}" width="16" height="16" rx="3" fill="none" stroke="${mint}" stroke-width="3"/><rect x="${cx+4}" y="${cy-2}" width="16" height="16" rx="3" fill="none" stroke="${mint}" stroke-width="3"/>`;
 const icons=text(1180,360,'拆开看，哪一环领先？',36,gray)+
  centers.map((cx,i)=>`<rect x="${cx-65}" y="400" width="130" height="130" rx="16" fill="none" stroke="${mint}" stroke-width="2"/>`+
   [gear,compass,chip,app][i]!(cx,465)+text(cx,580,['制造','设计','关键设备','应用'][i]!,32,white,'middle')).join('');
 const groups=['base','stack','shipLabel','notEqual','icons'];
 const parts:Record<string,string>={base:board('货卖得多，技术就领先吗？','同一种产品，先分清比较的是哪种能力'),stack,shipLabel,notEqual,icons};
 return {groups,parts,steps:[
  step(undefined,0,1,'show'),step('base',0,17,'show'),step('stack',12,65,'unit_reveal'),
  step('shipLabel',55,73,'show'),step('notEqual',235,252,'show'),step('icons',399,416,'show')]};
}

function chapter5(){ // 项目没效果，钱还会照拨吗？ 534 帧
 const bypassNode=`<rect x="700" y="320" width="300" height="80" rx="14" fill="none" stroke="${gold}" stroke-width="3" stroke-dasharray="10 8"/>`+
  text(850,372,'照常拨款',38,gold,'middle')+text(1020,372,'反馈未被采纳',38,gold);
 const loop=`<path d="M1370 600 C 1370 760 330 760 330 600" fill="none" stroke="${gold}" stroke-width="3"/>`+
  `<polyline points="318,620 330,600 342,620" fill="none" stroke="${gold}" stroke-width="3"/>`+text(850,800,'调整后再看效果',42,gold,'middle');
 const groups=['base','eval','line1','deviate','line2','decide','loop','bypassLine','bypassNode'];
 const parts:Record<string,string>={
  base:board('项目没效果，钱还会照拨吗？','判断能否纠错，先看坏消息能不能改变下一笔拨款'),
  eval:node(180,470,300,120,'项目评估',mint),
  line1:arrow(480,530,700,530,mint),
  deviate:node(700,470,300,120,'发现偏差',mint),
  line2:arrow(1000,530,1220,530,mint),
  decide:node(1220,470,300,120,'调整或停拨',mint),
  loop,
  bypassLine:arrow(850,470,850,400,gold,'10 8'),
  bypassNode};
 return {groups,parts,steps:[
  step(undefined,0,1,'show'),step('base',0,17,'show'),step('eval',0,17,'show'),
  step('line1',101,124,'draw'),step('deviate',101,118,'show'),
  step('line2',224,247,'draw'),step('decide',224,241,'show'),step('loop',224,272,'draw'),
  step('bypassLine',318,352,'draw'),step('bypassNode',318,335,'show')]};
}

function apply(scene:any,scene_id:string,art:{groups:string[];parts:Record<string,string>;steps:any[]}):void{
 assert.equal(scene.scene_id,scene_id);
 const p=scene.layers[0].primitives.find((x:any)=>x.kind==='svg_group');
 assert(p&&p.view_box==='0 0 1920 1080');
 assert.equal(scene.layers.length,1);
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">'+
  art.groups.map(id=>`<g id="${id}">${art.parts[id]}</g>`).join('')+'</svg>';
 p.svg=svg;p.output_sha256=sha(svg);p.reveal_group_ids=art.groups;
 scene.reveal_steps=art.steps;
 assert(art.steps.every(s=>s.end_frame<=scene.duration_frames));
}

/** 由 MAIN 在 six.mts 现有 edit 全部结束后调用。 */
export function refinePair(scenes:any[]):void{
 assert.equal(scenes.length,14);
 apply(scenes[1],'quality-c02-p03-3',chapter2());
 apply(scenes[11],'quality-c05-p05-2',chapter5());
}
