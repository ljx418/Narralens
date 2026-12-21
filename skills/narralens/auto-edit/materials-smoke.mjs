import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const client=new Client({name:'materials-check',version:'1'});
try {
  await client.connect(new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('./materials.mjs',import.meta.url))]}));
  const {tools}=await client.listTools();
  assert.equal(tools.length,1);
  const query=args=>client.callTool({name:'material_candidates',arguments:args});
  const result=await query({limit:1});
  assert(!result.isError);
  const {out}=JSON.parse(result.content[0].text);
  for(const group of out){
    const {collection,video_count,sampled_videos,sample_count,counts}=group;
    console.log(collection,video_count,sampled_videos,sample_count);
    assert(group.candidates.length===1);
    const purpose=Object.keys(counts).find(k=>counts[k]>0);
    assert(purpose);
    const match=await query({collection,purpose});
    for(const hit of JSON.parse(match.content[0].text).out[0].candidates){
      assert(hit.start_s<=hit.at_s && hit.at_s<hit.end_s);
      assert(hit.hints.includes(purpose));
      assert.deepEqual(Object.keys(hit),['ref','at_s','duration_s','start_s','end_s','audio','required','mute','hints']);
    }
  }
  const photos=await query({kind:'image'});
  for(const group of JSON.parse(photos.content[0].text).out){
    console.log(group.collection,group.photo_count);
    for(const hit of group.candidates)assert.deepEqual(Object.keys(hit),['ref','kind','audio','required','style','purpose']);
  }
  for(const a of [{kind:'other'},{collection:'../'},{limit:100},{path:'x'}])assert((await query(a)).isError);
} finally {await client.close()}
