import {useCallback,useEffect,useRef,useState} from 'react';
import type {Intake,Meta} from '../../contracts/agent-driven-types.js';
import {readPendingIntakes,confirmIntake} from '../intake-client.js';
import {TitleCandidateEntry} from './TitleCandidateEntry.js';
import {TITLE_CANDIDATE_QUESTION_ID} from './title-candidates.js';
import './IntakeInbox.css';

/** Creative confirmation only. The driving Agent creates the project from the
 * resulting original Decision; this page grants no execution or source write. */
export function IntakeInbox(){
 const [items,setItems]=useState<Intake[]>([]),[more,setMore]=useState(false);
 const [busy,setBusy]=useState<string|null>(null),[loading,setLoading]=useState(true);
 const [error,setError]=useState(''),[message,setMessage]=useState('');
 const [titleBusy,setTitleBusy]=useState<Record<string,boolean>>({});
 const sequence=useRef(0),alive=useRef(true),inFlight=useRef(false);
 const keys=useRef(new Map<string,Meta>());
 const load=async()=>{
  const serial=++sequence.current;setLoading(true);setError('');
  try{const page=await readPendingIntakes();if(alive.current&&serial===sequence.current){setItems(page.intakes);setMore(page.has_more);}}
  catch{if(alive.current&&serial===sequence.current)setError('待确认创作暂不可读，请刷新；会话失效时从本机启动入口重新打开。');}
  finally{if(alive.current&&serial===sequence.current)setLoading(false);}
 };
 useEffect(()=>{alive.current=true;void load();return()=>{alive.current=false;sequence.current++;};},[]);
 // The title area reports that it is waiting on the Host. The parent holds its own
 // confirmation while it does: the questions it shows were read before the title was
 // prepared, so they cannot say that the title is settled.
 const reportTitleBusy=useCallback((intakeId:string,waiting:boolean)=>{
  setTitleBusy(current=>{
   if((current[intakeId]===true)===waiting)return current;
   const next={...current};
   if(waiting)next[intakeId]=true;else delete next[intakeId];
   return next;
  });
 },[]);
 const confirm=async(item:Intake)=>{
  if(inFlight.current||loading||item.questions.some(q=>q.state==='open'))return;
  inFlight.current=true;setBusy(item.intake_id);setError('');setMessage('');
  const slot=`${item.intake_id}@${item.version}:${item.brief_sha256}`;
  let meta=keys.current.get(slot);if(!meta){meta={idempotency_key:'ui-intake-'+crypto.randomUUID(),correlation_id:crypto.randomUUID()};keys.current.set(slot,meta);}
  try{
   await confirmIntake(item,meta);
   if(alive.current){setMessage('intake_profile' in item.brief && !item.next_actions.includes('research_profile_available') ? `“${item.brief.topic}”的内容确认已记录；研究片制作入口尚未就绪，当前不会创建工程。` : `“${item.brief.topic}”的创作确认已记录，请回到 Agent 继续创建工程；完成后刷新下方工程列表。`);await load();}
   // A later, explicit reconfirmation can renew an expired creation decision.
   keys.current.delete(slot);
  }catch(error){
   if(!alive.current)return;
   // The Host refuses a confirmation whose title is still open, and it names the reason.
   const code=error instanceof Error?error.message:'';
   setError(code==='APPROVAL_REQUIRED'
    ?'标题还没有定下来，这次没有确认创作内容；先在上面选一个标题、写一个，或点“稍后再说”，再回来确认。'
    :'确认结果尚未核实，请刷新后核对；再次点击会沿用本次请求，不会把失败显示为成功。');
  }
  finally{inFlight.current=false;if(alive.current)setBusy(null);}
 };
 return <section className="nl-intake-inbox" aria-labelledby="nl-intake-title">
  <header><div><h2 id="nl-intake-title">待确认创作</h2><p>先与 Agent 确定大纲、旁白和素材方向，再在这里确认创建。</p></div><button type="button" disabled={loading||busy!==null} onClick={()=>void load()}>刷新创作</button></header>
  {loading?<p role="status">正在读取创作简报…</p>:null}
  {error?<p role="alert">{error}</p>:null}{message?<p role="status">{message}</p>:null}
  {!loading&&!error&&items.length===0?<p>暂无待创建的简报。把想法告诉 Agent，它准备好后会引导你回到这里。</p>:null}
  {items.map(item=><details key={item.intake_id} data-nl-intake={item.intake_id}>
   <summary>{item.brief.topic} · {item.confirmed?'确认已记录，可重新确认':'等待确认'}</summary>
   <dl><div><dt>面向谁</dt><dd>{item.brief.audience}</dd></div><div><dt>目标时长</dt><dd>{item.brief.duration_seconds === null ? '待规划（未生成声音）' : `${item.brief.duration_seconds} 秒（目标）`}</dd></div>
    <div><dt>大纲与表达</dt><dd className="nl-intake-text">{item.brief.concept_summary}</dd></div>
    <div><dt>素材方向</dt><dd>{item.brief.content_brief.material_strategy.selection_notes}</dd></div>
    <div><dt>画面风格</dt><dd>{item.brief.content_brief.style.visual_direction}</dd></div>
    <div><dt>旁白风格</dt><dd>{item.brief.content_brief.style.voice_direction}</dd></div>
    <div><dt>字幕风格</dt><dd>{item.brief.content_brief.style.subtitle_direction}</dd></div></dl>
   {item.questions.some(q=>q.state==='open'&&q.question_id!==TITLE_CANDIDATE_QUESTION_ID)?<div><p>这些问题需要先回到 Agent 回答：</p><ul>{item.questions.filter(q=>q.state==='open'&&q.question_id!==TITLE_CANDIDATE_QUESTION_ID).map(q=><li key={q.question_id}>{q.prompt}</li>)}</ul></div>:null}
   <TitleCandidateEntry intake={item} onChanged={load} onBusyChange={waiting=>reportTitleBusy(item.intake_id,waiting)}/>
   {'intake_profile' in item.brief ? <p>{item.next_actions.includes('research_profile_available')?'分章研究内容已保存；确认内容后，Agent可创建研究工程。小样与完整首章仍需分别核对。':'分章研究内容已保存；时长可以暂未确定。制作入口尚未就绪，确认内容不会启动生成。'}</p> : null}<p>需要修改内容时，回到 Agent 调整简报后再刷新此页。</p>
   {item.questions.some(q=>q.state==='open'&&q.question_id===TITLE_CANDIDATE_QUESTION_ID)?<p>标题还没有定下来：先在上面选一个、写一个，或点“稍后再说”，再确认创作内容。</p>:null}
   <button type="button" disabled={loading||busy!==null||titleBusy[item.intake_id]===true||item.questions.some(q=>q.state==='open')} onClick={()=>void confirm(item)}>{busy===item.intake_id?'正在记录…':item.confirmed?('intake_profile' in item.brief?'重新确认研究内容':'重新确认，供 Agent 继续创建'):'确认以上创作内容'}</button>
  </details>)}
  {more?<p>当前显示最近 16 份。较早的简报可让 Agent 按原简报编号继续读取。</p>:null}
 </section>;
}
