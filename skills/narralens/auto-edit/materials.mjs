// Session-only, read-only view of two authorized NL-019 offline indexes.
// No Host calls, paths, raw captions, transcripts, thumbnails or writable project state.
import {readFile} from 'node:fs/promises';
import {Server} from '@modelcontextprotocol/sdk/server/index.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {CallToolRequestSchema, ListToolsRequestSchema} from '@modelcontextprotocol/sdk/types.js';

const root = new URL('../../../var/main-transfer/NL-019/', import.meta.url);
const groups = ['food', 'travel'];
// Only coarse, non-identifying labels may leave the local index.
const hints = [
  ['食物细节', /\b(food|dish|meat|plate|skewers?|bowl|chicken|beef|noodles?)\b/i],
  ['制作过程', /\b(grill\w*|cook\w*|fire|barbecue|bbq|flames?)\b/i],
  ['环境交代', /\b(street|buildings?|shops?|restaurant|city|market|skyline)\b/i],
  ['移动过渡', /\b(walk\w*|cars?|trains?|bus|station|road|bike|airplane)\b/i],
  ['空镜候选', /\b(water|river|trees?|sky|mountain|park|garden|sunset)\b/i],
  ['人物观察', /\b(person|man|woman|people|men|women)\b/i],
];
const labels = hints.map(([name]) => name);
const schema = {type:'object', additionalProperties:false, properties:{
  kind:{type:'string',enum:['video','image']}, collection:{type:'string',enum:groups}, purpose:{type:'string',enum:labels},
  offset:{type:'integer',minimum:0}, limit:{type:'integer',minimum:1,maximum:20}
}};
async function scan(key, purpose, offset=0, limit=6, kind='video') {
  if (!['video','image'].includes(kind) || (kind==='image' && purpose!==undefined) || !groups.includes(key) || (purpose!==undefined && !labels.includes(purpose))
      || !Number.isSafeInteger(offset) || offset<0 || !Number.isInteger(limit) || limit<1 || limit>20)
    throw Error('invalid query');
  const read = name => readFile(new URL(key+name, root),'utf8');
  const index=JSON.parse(await read('.json'));
  const selected=JSON.parse(await readFile(new URL('../NL-022/selection.json',root),'utf8'));
  const admitted=index.filter(r=>{
    const x=selected[key+'-'+r.id];
    return Number.isSafeInteger(r.id) && x?.status==='keep' && x.sample && x.sample===r.sample &&
      (kind==='image'? x.image===true && /\.(jpg|jpeg|png|webp|mpo)$/i.test(r.path):
        x.image===false && /\.mp4$/i.test(r.path) && Number.isFinite(x.start) && Number.isFinite(x.end) &&
        x.start>=0 && x.start<x.end && x.end<=r.duration);
  });
  if(kind==='image')return {collection:key,kind,photo_count:admitted.length,
    candidates:admitted.slice(offset,offset+limit).map(r=>({ref:key+'-'+r.id,kind,audio:false,required:!!selected[key+'-'+r.id].required,style:selected[key+'-'+r.id].style||null,purpose:selected[key+'-'+r.id].purpose||null})),
    next:offset+limit<admitted.length?offset+limit:null};
  const rows=admitted;
  const items = new Map(rows.map(r=>[r.id,r]));
  const samples = new Map();
  for(const line of (await read('-vision.jsonl')).split(/\r?\n/).filter(Boolean)){
    const [stem,caption]=JSON.parse(line);
    const m=/^(\d+)_(\d+)$/.exec(stem);
    if(!m || typeof caption!=='string') continue;
    const id=Number(m[1]), t=Number(m[2])/10, row=items.get(id);
    if(!row || !Number.isSafeInteger(id) || !Number.isFinite(row.duration) || t>=row.duration) continue;
    const {start,end}=selected[key+'-'+id];
    if(t<start||t>=end)continue;
    samples.set(stem, {ref:key+'-'+id, at_s:t, duration_s:row.duration, start_s:start, end_s:end,
      audio: Number.isInteger(row.audio), required:!!selected[key+'-'+id].required, mute:!!selected[key+'-'+id].mute, hints:hints.filter(([,re])=>re.test(caption)).map(([name])=>name)});
  }
  const all=[...samples.values()];
  const hits=all.filter(x=>!purpose||x.hints.includes(purpose));
  const sampled=new Set(all.map(x=>x.ref));
  return {collection:key,video_count:rows.length,sampled_videos:sampled.size,
    unsampled_refs:rows.filter(r=>Number.isSafeInteger(r.id)).map(r=>key+'-'+r.id).filter(ref=>!sampled.has(ref)),
    sample_count:all.length,matching_samples:hits.length,
    counts:Object.fromEntries(labels.map(l=>[l,all.filter(x=>x.hints.includes(l)).length])),
    candidates:hits.slice(offset,offset+limit),next:offset+limit<hits.length?offset+limit:null};
}
const server = new Server({name:'narralens-materials',version:'0.1.0'},{capabilities:{tools:{}}});
server.setRequestHandler(ListToolsRequestSchema,async()=>({tools:[{
  name:'material_candidates',description:'只读查询筛选后的可用区间。kind=image 查询照片，不传 purpose。按用途返回匿名采样点和候选标签，非事实、非完整镜头。food 美食，travel 旅行。先查清单再按用途查询。',
  annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},inputSchema:schema
}]}));
server.setRequestHandler(CallToolRequestSchema,async ({params})=>{
  try{
    const a=params.arguments??{};
    if(params.name!=='material_candidates'||Object.keys(a).some(k=>!Object.hasOwn(schema.properties,k))) throw Error();
    const out=[];
    for(const key of a.collection===undefined?groups:[a.collection])out.push(await scan(key,a.purpose,a.offset,a.limit,a.kind));
    return {content:[{type:'text',text:JSON.stringify({evidence:'NL-019 Florence sampled captions + rules; unverified; check original before use',out})}]};
  }catch{return {isError:true,content:[{type:'text',text:'查询参数错误或本地索引不可用。请核对 NL-019 索引与 NL-022 筛选表。'}]}}
});
await server.connect(new StdioServerTransport());
