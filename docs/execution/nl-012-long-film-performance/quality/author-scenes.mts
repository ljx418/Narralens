// Candidate authoring only. Stage references must be rebound through actual Host receipts.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {validateAgentDefinition} from '../../../../src/contracts/agent-driven-validator.ts';
import {canonicalDigest} from '../../../../src/host/creative/digest.ts';
import {checkExplainerScenes,compileExplainerScene} from '../../../../src/host/render/explainer-scene-compiler.ts';
const [base,out,flag]=process.argv.slice(2);
const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
const digest=(s:string|Buffer)=>createHash('sha256').update(s).digest('hex');
const bundle=read(join(base,'bound37.json'));
const test=flag==='--offline';
mkdirSync(out,{recursive:true});
const board=bundle.payloads.chapters.storyboard;
const source=readFileSync(new URL('../../chat-to-video-v1/inputs/china-us-2040/full-film-preparation/population-chart-inputs.json',import.meta.url));
const data=JSON.parse(source.toString());
assert.equal(data.edition,'UN WPP2024');assert.equal(data.variant,'Medium');
const teal='#68e0bf',gold='#ffce79',soft='#b5cbd1',white='#f6f6ed';
const esc=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;');
const text=(x:number,y:number,t:string,size=52,color=white,anchor='start')=>
 '<text x="'+x+'" y="'+y+'" font-size="'+size+'" font-weight="600" fill="'+color+'" text-anchor="'+anchor+'">'+esc(t)+'</text>';
const box=(x:number,y:number,w:number,h:number,color:string,r=12)=>
 '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+color+'"/>';
const stroke=(d:string,c=soft,w=6)=>'<path d="'+d+'" stroke="'+c+'" stroke-linecap="round" stroke-linejoin="round" fill="none" stroke-width="'+w+'"/>';
const dot=(x:number,y:number,r:number,c:string)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"/>';
type Beat=[number,string,string?];
const created:any[]=[];
function add(id:string,title:string,beats:Beat[],fact=false,window=false){
 const shot=board.shots.find((s:any)=>s.shot_id==='shot-'+id);assert(shot);
 const start=board.shots.slice(0,board.shots.indexOf(shot)).reduce((sum:number,x:any)=>sum+x.duration_frames,0);
 const cues=board.subtitle_cues.filter((c:any)=>c.start_frame>=start&&c.start_frame<start+shot.duration_frames);
 const groups=['base',...beats.map((_,i)=>'beat'+i)];
 let art=window?box(80,89,1760,174,'#102737',28):box(80,89,1760,786,'#102737',28);
 art+=box(142,146,82,11,teal,4)+text(145,230,title,62);
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" font-family="WenQuanYi Zen Hei,Microsoft YaHei,sans-serif"><g id="base">'+art+'</g>'+beats.map((b,i)=>'<g id="beat'+i+'">'+b[1]+'</g>').join('')+'</svg>';
 const sha=fact?digest(source):canonicalDigest({title,cues});
 const steps=[{layer_id:'art',start_frame:0,end_frame:1,action:'show'},...[0,...beats.map(b=>b[0])].map((t,i)=>{
   const action=i===0?'show':beats[i-1][2]??'show';
   if(t)assert(cues.some((c:any)=>c.start_frame===t+start),'stale cue '+id+' '+t);
   return {layer_id:'art',group_id:groups[i],start_frame:t,end_frame:t+(action==='draw'?40:17),action};
 })];
 created.push({scene_id:'quality-'+id,shot_id:shot.shot_id,paragraph_id:shot.paragraph_id,duration_frames:shot.duration_frames,
 fps:30,design_width:1920,design_height:1080,coordinate_unit:'centipixel',recipe:fact?'comparison_v1':'conditional_chain_v1',
 sources:[{source_id:'basis',kind:fact?'verified_data':'analysis_framework',sha256:sha,label:fact?'UN WPP2024 Medium projection / population-chart-inputs.json':'Editorial reading of '+shot.paragraph_id+' / '+title}],
 claims:[{claim_id:'claim',kind:fact?'fact':'analysis',source_ids:['basis']}],
 layers:[{layer_id:'art',claim_ids:['claim'],primitives:[{kind:'svg_group',svg,source_ref:'basis',backend:'narralens_authored',
 backend_version:'1',view_box:'0 0 1920 1080',source_sha256:sha,output_sha256:digest(svg),license:'Narralens local review',reveal_group_ids:groups}]}],
 reveal_steps:steps,timing_binding:{shot_start_frame:start}});
}
function flow(id:string,title:string,labels:string[],times:number[],answer:string){
 const beats:Beat[]=[];
 labels.forEach((t,i)=>{
   const x=362+590*i;
   const c=i===2?gold:teal;
   const symbol=i===0?stroke('M286 471v-92h152v92z M320 438l28 -26 28 12 30 -26',c,9):
    i===1?stroke('M870 377h164l-63 65v37h-38v-37z',c,9):
    dot(x,423,65,'#423f36')+text(x,451,'？',83,c,'middle');
   beats.push([times[i],(i?stroke('M'+(x-384)+' 425 h170 l-22 -18 m22 18 l-22 18',soft):'')+symbol+text(x,590,t,51,c,'middle')]);
 });
 beats.push([times[3],stroke('M150 675H1770','#365562',3)+text(960,786,answer,53,white,'middle')]);
 add(id,title,beats);
}
add('c03-p01-2','人少了，产出就一定减少吗？',[
 [2,dot(364,422,80,'#1e5358')+stroke('M364 369v53l42 25',teal,12)+text(364,598,'总工时',55,teal,'middle')],
 [69,text(662,465,'×',108,soft,'middle')+[0,1,2].map(i=>box(868+62*i,433-41*i,48,65+41*i,teal,4)).join('')+text(960,598,'每小时产出',55,teal,'middle')],
 [196,text(1258,465,'=',108,soft,'middle')+stroke('M1450 380l100 -44 100 44v90l-100 44 -100 -44z M1450 380l100 44 100 -44 M1550 424v90',gold,9)+text(1550,598,'总产出',55,gold,'middle')],
 [313,stroke('M150 675H1770','#365562',3)+text(960,786,'就业人数和工时也在变，不能只看总人口',53,white,'middle')]]);
flow('c04-p02-0','生产效率提高，工资就会涨吗？',['产品卖得动','利润怎么分','转岗有去处吗'],[0,64,157,257],'从企业到个人，中间还隔着好几道关');
flow('c05-p05-2','方向错了，能及时调头吗？',['项目效果','反馈渠道','调整决策'],[0,101,224,318],'看实际规则，别让制度名称替你下结论');
add('c02-p03-3','拿到出货量，能判断技术领先吗？',[
 [32,box(120,640,515,154,'#0f303e')+text(176,737,'出货量',60)],
 [235,box(646,640,550,154,'#0f303e')+text(700,737,'≠ 全面领先',60,gold)],
 [399,box(1208,640,585,154,'#0f303e')+text(1250,737,'设计 · 制造 · 应用',50,teal)]],false,true);
add('c05-p01-1','两条历史路径，先拆成两个问题',[
 [16,text(235,375,'资金向哪里流？',58,teal)+stroke('M238 520h146l116 -66h260 M384 520l116 66h260',teal,10)+text(776,470,'产业',44)+text(776,602,'金融',44)],
 [140,text(1030,375,'问题能被发现吗？',58,gold)+stroke('M1040 520h70l25 -58 48 119 31 -61h120 M1410 520h220',gold,11)+box(1350,444,38,150,'#b36251')],
 [226,text(970,775,'信号传不到，资源就很难及时调整',49,white,'middle')]]);
add('c06-p03-1','两个风险，能代入同一个数字吗？',[
 [0,stroke('M262 480h482l-68 83H337z M330 584q40 -30 80 0t80 0t80 0t80 0',teal,10)+[0,1,2].map(i=>box(340+i*102,403,92,64,teal,5)).join('')+text(498,680,'贸易通道',52,white,'middle')],
 [103,[0,1,2].map(i=>box(1150+i*110,537-i*72,88,72+i*72,gold,5)).join('')+text(1300,680,'投入变化',52,white,'middle')],
 [185,text(927,539,'≠',120,gold,'middle')+text(924,806,'情景示意，影响幅度尚未测算',39,soft,'middle')]]);
add('c06-p05-1','多重冲击，为什么不能简单相加？',[
 [0,dot(375,477,119,'#1e5358')+text(375,495,'冲击',55,white,'middle')],
 [45,stroke('M502 477C670 477 660 354 813 354 M502 477C670 477 660 600 813 600',teal,9),'draw'],
 [165,text(850,373,'资源重分配',50,teal)+text(850,619,'参与者更谨慎',50,teal)],
 [255,stroke('M1205 354Q1310 354 1370 477Q1310 600 1205 600',soft)+text(1420,495,'相互影响',47,gold)],
 [449,text(960,783,'先追踪贸易、成本和财政，再标出缺失数据',49,white,'middle')]]);
function ages(key:string,year:number):number[]{
 const v=data.countries[key].age_population[data.years.indexOf(year)];
 assert(v.length===101&&v.every((x:number)=>Number.isFinite(x)&&x>=0));return v;
}
const total=(v:number[])=>v.reduce((a,b)=>a+b,0);
const years=[2026,2040,2050];
const countries=['CHN','JPN','KOR','VNM'];
const profiles:Beat[]=countries.map((key,i)=>{
 const x=254+401*i;
 let art=text(x+142,335,['中国','日本','韩国','越南'][i],45,i===0?gold:white,'middle');
 const v=ages(key,2026);
 art+=v.map((n,k)=>box(x,766-3.96*k,Math.round(13000*n/total(v)),3.7,i===0?gold:teal,0)).join('');
 return [[0,63,142,243][i],art];
});
profiles.push([333,text(140,387,'100+',32,soft)+text(167,584,'50',32,soft)+text(177,770,'0',32,soft)+text(238,842,'每一条代表一个年龄组  ·  等比例显示各组占本国总人口的比重',34,soft)]);
add('c03-p02-1','2026 年年龄切面   /   联合国 WPP 2024 中方案投影',profiles,true);
const ratios=years.map(year=>{const v=ages('CHN',year);return Math.round(100*total(v.slice(65))/total(v.slice(15,65)));});
assert.deepEqual(ratios,[22,42,52]);
add('c03-p03-3','中国老年抚养比   /   联合国 WPP 2024 中方案投影',[
 [0,ratios.map((r,i)=>box(328+i*525,659-r*6,220,r*6,i===2?gold:teal,4)+text(438+i*525,629-r*6,'约 '+r,48,white,'middle')+text(438+i*525,719,String(years[i]),43,soft,'middle')).join('')],
 [128,text(960,812,'每百名 15–64 岁人口对应的 65 岁及以上人数，不等同实际缴费比',40,gold,'middle')]],true);
for(const [stage,payload] of Object.entries<any>(bundle.payloads)){
 const b=payload.storyboard, binding=b.explainer_scenes[0].timing_binding;
 for(const shot of b.shots){
   if(!test)shot.asset_id=read(join(out,'registration-'+shot.shot_id+'.json')).response.asset_id;
   const newScene=created.find(s=>s.shot_id===shot.shot_id);
   if(newScene)b.explainer_scenes.push({...newScene,timing_binding:{...binding,...newScene.timing_binding}});
 }
 const order=b.shots.map((s:any)=>s.shot_id);
 b.explainer_scenes.sort((a:any,b:any)=>order.indexOf(a.shot_id)-order.indexOf(b.shot_id));
 validateAgentDefinition('Storyboard',b);checkExplainerScenes(b);
 for(const scene of b.explainer_scenes)writeFileSync(join(out,scene.scene_id+'.html'),compileExplainerScene(scene,960,540));
 bundle.detail[stage].scenes=b.explainer_scenes.length;
 const digest=canonicalDigest(b);bundle.detail[stage].storyboard_sha256=digest;
 const ref=bundle.offline_reference_preview[stage];ref.storyboard_ref.sha256=digest;
 if(!test)ref.narration_asset_id=read(join(out,'registration-voice-'+stage+'.json')).response.asset_id;
 console.log(stage,b.shots.length,b.explainer_scenes.length,digest);
}
if(!test)bundle.project_id=read(join(out,'bootstrap-job-terminal.json')).project_id;
writeFileSync(join(out,'bound37.json'),JSON.stringify(bundle,null,2));
