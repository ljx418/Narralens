import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export function unitsScene(scene:any){
const sha=(x:string)=>createHash('sha256').update(x).digest('hex');
const p=scene.layers[0].primitives[0];
assert.equal(p.source_sha256,'58b2fa272d16db306702023c57540a3b31fd21a1a428ae621cf666824e619574');
const labels=[...p.svg.matchAll(/<text [^>]*>([^<]*%)<\/text>/g)].map(m=>m[1]);
const values=labels.slice(-2).map(t=>Number(t.replace(/[^0-9]/g,'')));
assert.deepEqual(values,[32,15]);
const [china,usa]=values;
const teal='#61e4c1',gold='#ffcc77',ink='#102736',white='#f5f2e8',gray='#aec6d3';
const label=(x:number,y:number,t:string,size=44,color=white)=>`<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="600">${t}</text>`;
const tile=(i:number,c:string)=>`<rect x="${200+i%10*51}" y="${325+Math.floor(i/10)*49}" rx="7" width="40" height="38" fill="${c}"/>`;
const units=(start:number,n:number,c:string)=>Array.from({length:n},(_,i)=>tile(i+start,c)).join('');
const beats:[string,number,number,string,string][]=[
 ['board',0,15,'show','<rect x="96" y="96" width="1728" height="784" rx="32" fill="'+ink+'"/>'+label(194,205,'全球制造业增加值，谁占了多少？',63)+label(198,270,'2024 年   /   联合国工发组织估计',38,gray)],
 ['world',102,145,'unit_reveal',units(0,100,'#2b4858')+label(836,391,'全球合计 100 格，每格代表 1%',44,gray)],
 ['china',214,279,'unit_reveal',units(0,china,teal)],
 ['value',279,290,'show',label(836,540,'中国',53)+label(1170,540,labels.at(-2)!,98,teal)],
 ['usa',320,359,'unit_reveal',units(china,usa,gold)],
 ['estimate',337,349,'show',label(836,665,'美国',53)+label(1170,665,labels.at(-1)!,80,gold)],
 ['difference',482,505,'show',label(836,788,'约三分之一，衡量的是规模',50)]
];
p.backend='narralens_authored';p.backend_version='1';p.license='Narralens local review';
p.svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080">'+beats.map(([id,,,,svg])=>'<g id="'+id+'">'+svg+'</g>').join('')+'</svg>';
p.output_sha256=sha(p.svg);p.reveal_group_ids=beats.map(b=>b[0]);
scene.reveal_steps=[scene.reveal_steps[0],...beats.map(([group_id,start_frame,end_frame,action])=>({layer_id:'art',group_id,start_frame,end_frame,action}))];
}
