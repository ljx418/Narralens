import {useEffect,useRef,useState} from 'react';
import type {Meta,WorkflowRun} from '../../contracts/agent-driven-types.js';
import type {AgentWorkbenchClient} from '../agent-workbench-client.js';
/** Uses the original trusted-UI authorization; the Agent reads it and starts
 * the original Run. No client-created grant or automatic content decision. */
export function PersonalRunControl({client,run,nowMs}:{client:AgentWorkbenchClient;run:WorkflowRun|null;nowMs:number}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const key=useRef<{scope:string;meta:Meta}|null>(null),pending=useRef(false),identity=useRef('');
 const scope=run?`${run.run_id}:${run.scope_digest}`:'';identity.current=scope;
 useEffect(()=>{setMessage('');},[scope]);
 if(!run||run.workflow.template_id!=='personal-short-film'||['completed','cancelled','failed'].includes(run.state))return null;
 const active=run.authorization?.state==='active'&&Date.parse(run.authorization.expires_at)>nowMs;
 const authorize=async()=>{
  if(pending.current||active)return;pending.current=true;setBusy(true);setMessage('');
  if(key.current?.scope!==scope)key.current={scope,meta:{idempotency_key:'ui-run-'+crypto.randomUUID(),correlation_id:crypto.randomUUID()}};
  try{await client.authorizeRun(run,key.current.meta);key.current=null;if(identity.current===scope)setMessage('授权已记录。Agent 可以继续当前计划；完整粗剪生成后会回到这里等你审片。');}
  catch{if(identity.current===scope)setMessage('授权结果尚未核实，请刷新观察后重试；本次请求标识会保留。');}
  finally{pending.current=false;if(identity.current===scope)setBusy(false);}
 };
 return <section className="m5-section" aria-label="本轮制作确认" data-nl-run-authorization={active?'active':'required'}>
  <h3>本轮制作</h3><p>按已确认的大纲准备完整粗剪，审片并采用后导出成片。</p>
  <p>范围：当前工程、本机固定流程、当前素材与风格版本。</p>
  {active?<p>当前计划已获授权。执行进度见顶部工作流。</p>:<button type="button" disabled={busy} onClick={()=>void authorize()}>{busy?'正在记录授权…':'允许 Agent 继续当前制作计划'}</button>}
  {message?<p role="status">{message}</p>:null}
 </section>;
}
