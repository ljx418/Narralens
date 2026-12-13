import type {ExplainerScene} from '../../../src/contracts/agent-driven-types.js';
export function sceneFixture(shot='s1',paragraph='p1',frames=30,recipe:ExplainerScene['recipe']='comparison_v1'):ExplainerScene{
 return {scene_id:'scene-'+shot,shot_id:shot,paragraph_id:paragraph,duration_frames:frames,fps:30,design_width:1920,design_height:1080,coordinate_unit:'centipixel',recipe,
 sources:[{source_id:'source1',sha256:'a'.repeat(64),kind:'verified_data',label:'unit provenance, not real empirical evidence'}],
 claims:[{claim_id:'claim1',kind:recipe==='comparison_v1'?'fact':'analysis',source_ids:['source1']}],
 layers:[{layer_id:'body',claim_ids:['claim1'],primitives:[{kind:'rect',x:1000,y:1000,width:50000,height:50000,fill:'#122831'},{kind:'text',x:2000,y:10000,font_size:4000,text:'解释关系',fill:'#edf0e9',anchor:'start'},{kind:'polyline',points:[[1000,1000],[10000,10000]],stroke:'#e6795e',stroke_width:500}]}],
 reveal_steps:[{start_frame:0,end_frame:frames,layer_id:'body',action:'draw'}]};
}
