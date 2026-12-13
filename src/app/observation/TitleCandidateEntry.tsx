import {useEffect,useRef,useState} from 'react';
import type {Intake,Meta,QuestionChoice} from '../../contracts/agent-driven-types.js';
import {answerTitleCandidate,prepareTitleCandidates} from '../intake-client.js';
import {readTitleConfirmation,titleQuestionConforms,titleQuestionOf,type TitleAnswerInput} from './title-candidates.js';

/**
 * The title area of the workbench.
 *
 * The title is the creator's own decision about their own project, so it is asked and
 * answered here, in the trusted workbench, through the question path that already
 * exists. Five rules shape this entry:
 *
 * - **The candidates come from the brief on screen.** They are prepared from this
 *   intake's own topic, summary, tone and audience, and they are editable: the creator
 *   may keep one, change one, or write a title of their own.
 * - **Nothing is published by preparing.** Preparing writes a question and nothing
 *   else. The title only becomes a fact when the creator answers, and the answer is
 *   read back from the same intake projection this page already reads.
 * - **A title without a valid answer reads as pending.** The entry says so instead of
 *   showing a title nobody chose.
 * - **Only this brief's own candidates are shown.** A question that carries the title
 *   identity but somebody else's labels is not shown at all: preparing the title again
 *   asks the Host for this brief's own candidates.
 * - **A draft belongs to one brief version.** The intake, the version and the brief
 *   digest are the identity of a draft, so a new brief version starts with no draft of
 *   the old one - the choice ids of the new version are the same ids as the old ones,
 *   and an edited value from the old version would otherwise be read as a choice of
 *   the new one. A reply that arrives after the version moved does not write into the
 *   new version either.
 * - **A confirmed brief keeps its title.** Once the brief is confirmed the entry is
 *   read-only: the title is bound to the closure the running work binds, and changing
 *   it here would move that closure under a live run. A confirmed brief whose title was
 *   never settled keeps that record and says so: the way to a title is a new version.
 */

/** What the entry says when the Host refused the change. */
function failureMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : '';
  if (code === 'REVISION_CONFLICT') return '简报或题目已经变化，这次标题没有写入；请刷新后重新准备。';
  if (code === 'NOT_FOUND') return '这份简报已不可访问，标题没有写入。';
  if (code === 'UNAUTHORIZED' || code === 'ORIGIN_REJECTED') return '会话已失效，标题没有写入；请重新打开工作台。';
  if (code === 'IDEMPOTENCY_CONFLICT') return '上一次请求的内容与这次不同，标题没有写入；请刷新后再试。';
  if (code === 'INVALID_REQUEST') return '这次标题请求不符合要求，标题没有写入；请刷新后再试。';
  if (code === 'TARGET_LOCKED') return '内容已确认，标题随之固定；需要改标题请回到 Agent 调整简报。';
  if (code === 'APPROVAL_REQUIRED') return '标题还没有定下来，这次没有写入；请先选一个标题或选择“稍后再说”。';
  if (code === 'TITLE_TEXT_EMPTY') return '标题不能为空。';
  if (code === 'TITLE_TEXT_TOO_LONG') return '标题太长了，请短一点再保存。';
  return '标题操作未完成；页面不会把失败显示为成功，请重试。';
}

export interface TitleCandidateEntryProps {
  /** The intake whose title this entry is about. */
  readonly intake: Intake;
  /** Re-reads the intake after a change. */
  readonly onChanged?: () => void | Promise<void>;
  /** Reports that this entry is waiting on the Host, so a parent may hold its own actions. */
  readonly onBusyChange?: (busy: boolean) => void;
}

export function TitleCandidateEntry({intake,onChanged,onBusyChange}:TitleCandidateEntryProps){
 const question=titleQuestionOf(intake);
 // A question that carries the title identity but not this brief's own candidates is a
 // legacy question: its labels are not this brief's, so the entry neither shows them
 // nor offers them for an answer. The workbench prepares the title again instead, and
 // the Host appends the canonical candidates to the same question.
 const usable=question&&titleQuestionConforms(question,intake.brief)?question:null;
 const confirmation=readTitleConfirmation(intake);
 // A confirmed brief is bound: its closure is what a running work binds.
 const locked=intake.confirmed;
 // The identity of a draft: the intake, the brief version and the brief digest. The
 // choice ids are the same on every version, so the version has to be part of the key.
 const scope=`${intake.intake_id}@${intake.version}:${intake.brief_sha256}`;
 const scopeRef=useRef(scope);scopeRef.current=scope;
 // The pending state and the failure belong to the scope they happened in: a reply for
 // an older version never shows up on a newer one.
 const [pending,setPending]=useState<string|null>(null);
 const [notice,setNotice]=useState<{scope:string;message:string}|null>(null);
 const [edits,setEdits]=useState<Record<string,string>>({});
 const [customs,setCustoms]=useState<Record<string,string>>({});
 const busy=pending===scope;
 const error=notice&&notice.scope===scope?notice.message:'';
 const keys=useRef(new Map<string,Meta>());
 // One idempotency key per content, so a repeated attempt is a replay and a different
 // statement is a new one.
 const metaFor=(slot:string):Meta=>{
  const key=`${scope}:${slot}`;
  let meta=keys.current.get(key);if(!meta){meta={idempotency_key:'ui-title-'+crypto.randomUUID(),correlation_id:crypto.randomUUID()};keys.current.set(key,meta);}
  return meta;
 };
 const editKey=(choiceId:string)=>`${scope}|${usable?.version??0}|${choiceId}`;
 const draftOf=(choice:QuestionChoice)=>edits[editKey(choice.choice_id)]??choice.label;
 const custom=customs[scope]??'';
 // The parent may hold its own actions while this entry waits for the Host. The
 // callback is read through a ref, so a parent that passes a new function on every
 // render does not restart the effect.
 const report=useRef(onBusyChange);report.current=onBusyChange;
 useEffect(()=>{
  report.current?.(busy);
  return()=>{report.current?.(false);};
 },[busy]);
 const prepare=async()=>{
  if(busy||locked)return;
  setPending(scope);setNotice(null);
  try{await prepareTitleCandidates(intake,metaFor('prepare'));if(scopeRef.current===scope)await onChanged?.();}
  catch(error){if(scopeRef.current===scope)setNotice({scope,message:failureMessage(error)});}
  finally{setPending(current=>current===scope?null:current);}
 };
 const submit=async(answer:TitleAnswerInput,slot:string)=>{
  if(busy||locked||!usable)return;
  setPending(scope);setNotice(null);
  try{await answerTitleCandidate(intake,usable,answer,metaFor(slot));if(scopeRef.current===scope)await onChanged?.();}
  catch(error){if(scopeRef.current===scope)setNotice({scope,message:failureMessage(error)});}
  finally{setPending(current=>current===scope?null:current);}
 };
 const adopt=async(choice:QuestionChoice)=>{
  const text=draftOf(choice).trim();
  if(!text){setNotice({scope,message:'标题不能为空。'});return;}
  // An unchanged candidate is the creator's choice of a candidate; an edited one is a
  // title the creator wrote.
  const answer:TitleAnswerInput=text===choice.label
   ?{action:'answer_choice',choice_id:choice.choice_id,text:null}
   :{action:'answer_text',text,choice_id:null};
  await submit(answer,`${answer.action}:${answer.action==='answer_choice'?answer.choice_id:text}`);
 };
 const submitCustom=async()=>{
  const text=custom.trim();
  if(!text){setNotice({scope,message:'标题不能为空。'});return;}
  await submit({action:'answer_text',text,choice_id:null},`answer_text:${text}`);
 };
 const headingId=`nl-title-${intake.intake_id}`;
 return <section className="nl-title-candidates" aria-labelledby={headingId}>
  <h3 id={headingId}>标题</h3>
  {confirmation.state==='confirmed'
   ?<p role="status">已确认标题：{confirmation.title}</p>
   :<p role="status">{confirmation.skipped?'标题待确认：已选择稍后再说。':'标题待确认：还没有你的标题。'}</p>}
  {usable&&usable.state==='open'&&!locked?<p>确认创作内容之前，先定下标题，或者选择“稍后再说”。</p>:null}
  {!usable
   ?<p>可以从这份简报本身准备候选标题。</p>
   :locked
    ?null
    :<div className="nl-title-candidates-list">
    {usable.choices.map(choice=><div key={choice.choice_id} className="nl-title-candidate">
     <input type="text" aria-label={`标题候选 ${choice.choice_id}`} value={draftOf(choice)} disabled={busy}
      onChange={event=>setEdits(current=>({...current,[editKey(choice.choice_id)]:event.target.value}))}/>
     <button type="button" aria-label={`用这一条：${choice.label}`} disabled={busy} onClick={()=>void adopt(choice)}>用这一条</button>
    </div>)}
    <div className="nl-title-candidate">
     <input type="text" aria-label="自己写标题" value={custom} disabled={busy} placeholder="也可以自己写一个标题"
      onChange={event=>setCustoms(current=>({...current,[scope]:event.target.value}))}/>
     <button type="button" disabled={busy} onClick={()=>void submitCustom()}>保存这个标题</button>
    </div>
    {usable.skip_allowed?<button type="button" disabled={busy} onClick={()=>void submit({action:'skip',text:null,choice_id:null},'skip')}>稍后再说</button>:null}
   </div>}
  {!usable&&!locked?<button type="button" disabled={busy} onClick={()=>void prepare()}>准备标题候选</button>:null}
  {locked
   ?confirmation.state==='confirmed'
    ?<p>内容已确认，标题随之固定；需要改标题请回到 Agent 调整简报。</p>
    :<p>内容已确认，但标题还没有定下来；这条记录保留。想定标题请回到 Agent 调整简报，用新版本再确认一次。</p>
   :null}
  {error?<p role="alert">{error}</p>:null}
 </section>;
}
