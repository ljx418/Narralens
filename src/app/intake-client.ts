import type {Decision,Intake,Meta,Question,QuestionAnswer} from '../contracts/agent-driven-types.js';
import {validateAgentDefinition} from '../contracts/agent-workbench-validator.js';
import {workbenchProofHeaders} from './workbench-session.js';
import {
 titleCandidateChoices,
 titleCandidatePrompt,
 titleTextProblem,
 TITLE_CANDIDATE_QUESTION_ID,
 type TitleAnswerInput,
} from './observation/title-candidates.js';

export interface PendingIntakes{readonly format:'narralens.pending-intakes@1';readonly intakes:Intake[];readonly has_more:boolean;}
export async function readPendingIntakes(fetcher:typeof fetch=fetch):Promise<PendingIntakes>{
 const response=await fetcher('/api/ui/v1/intakes',{credentials:'same-origin',cache:'no-store',redirect:'error',headers:workbenchProofHeaders()});
 if(!response.ok)throw Error('INTAKES_UNAVAILABLE');
 const value=await response.json();
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='format,has_more,intakes'||value.format!=='narralens.pending-intakes@1'||typeof value.has_more!=='boolean'||!Array.isArray(value.intakes)||value.intakes.length>16)throw Error('INVALID_PENDING_INTAKES');
 const intakes=value.intakes.map((item:unknown)=>validateAgentDefinition<Intake>('Intake',item));
 if(new Set(intakes.map((item:Intake)=>item.intake_id)).size!==intakes.length)throw Error('DUPLICATE_INTAKE');
 return {format:value.format,intakes,has_more:value.has_more};
}
export async function confirmIntake(intake:Intake,meta:Meta,fetcher:typeof fetch=fetch):Promise<Decision>{
 const current=validateAgentDefinition<Intake>('Intake',intake);
 if(current.questions.some(q=>q.state==='open'))throw Error('ANSWER_QUESTIONS_FIRST');
 const response=await fetcher('/api/agent/v1/intakes/'+encodeURIComponent(current.intake_id)+'/decision',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{...workbenchProofHeaders(),'Content-Type':'application/json'},body:JSON.stringify({meta,intake_id:current.intake_id,intake_version:current.version,brief_sha256:current.brief_sha256,choice:'confirm_brief'})});
 // The Host owns the code, and it says more than "unverified": a confirmation that
 // waits for the title is refused with APPROVAL_REQUIRED, and the page has to say so
 // instead of reporting an unknown failure.
 if(!response.ok)throw Error(await readAgentFailure(response,'INTAKE_CONFIRMATION_UNVERIFIED'));
 const decision=validateAgentDefinition<Decision>('Decision',await response.json());
 if(decision.intake_id!==current.intake_id||decision.intake_version!==current.version||decision.brief_sha256!==current.brief_sha256||decision.choice!=='confirm_brief')throw Error('INTAKE_CONFIRMATION_MISMATCH');
 return decision;
}
/** The failure code of an agent route, when it named one. The Host owns the code. */
async function readAgentFailure(response:Response,fallback='TITLE_OPERATION_UNVERIFIED'):Promise<string>{
 let code=fallback;
 try{const body=await response.json() as {code?:unknown};if(body&&typeof body==='object'&&typeof body.code==='string'&&/^[A-Z][A-Z_]*$/u.test(body.code))code=body.code;}catch{}
 return code;
}
function readQuestion(value:unknown):Question{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('INVALID_TITLE_QUESTION');
 const question=value as Question;
 if(typeof question.question_id!=='string'||typeof question.version!=='number'||typeof question.input_digest!=='string'||!Array.isArray(question.choices))throw Error('INVALID_TITLE_QUESTION');
 return question;
}
function readQuestionAnswer(value:unknown):QuestionAnswer{
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('INVALID_TITLE_ANSWER');
 const answer=value as QuestionAnswer;
 if(typeof answer.answer_id!=='string'||typeof answer.version!=='number'||answer.question_id!==TITLE_CANDIDATE_QUESTION_ID)throw Error('INVALID_TITLE_ANSWER');
 return answer;
}
/**
 * Prepares the title candidates of an intake.
 *
 * The question carries the controlled identity of the title question and the candidates
 * that this brief derives; it is the same registered question route every other
 * question uses, and the Host owns what it stores. The preparation is bound to the
 * intake version it was read from, so a brief that moved in the meantime is refused
 * instead of answered against the wrong version.
 */
export async function prepareTitleCandidates(intake:Intake,meta:Meta,fetcher:typeof fetch=fetch):Promise<Question>{
 const current=validateAgentDefinition<Intake>('Intake',intake);
 const response=await fetcher('/api/agent/v1/intakes/'+encodeURIComponent(current.intake_id)+'/questions',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{...workbenchProofHeaders(),'Content-Type':'application/json'},body:JSON.stringify({meta,intake_id:current.intake_id,expected_intake_version:current.version,question_id:TITLE_CANDIDATE_QUESTION_ID,expected_question_version:0,input_digest:current.brief_sha256,prompt:titleCandidatePrompt(current.brief),kind:'choice',choices:titleCandidateChoices(current.brief),skip_allowed:true})});
 if(!response.ok)throw Error(await readAgentFailure(response));
 return readQuestion(await response.json());
}
/**
 * Records the creator's own title.
 *
 * The answer goes to the trusted workbench route, so the answer is the creator's own
 * statement in a session that can be traced to a person. It binds the question version
 * it answers and the answer version it replaces, so an answer that lost a race is
 * refused instead of overwriting somebody else's statement.
 */
export async function answerTitleCandidate(intake:Intake,question:Question,answer:TitleAnswerInput,meta:Meta,fetcher:typeof fetch=fetch):Promise<QuestionAnswer>{
 const current=validateAgentDefinition<Intake>('Intake',intake);
 if(question.question_id!==TITLE_CANDIDATE_QUESTION_ID)throw Error('NOT_A_TITLE_QUESTION');
 // The same bound the Host applies, checked here so a title the creator sees accepted
 // is a title the Host keeps.
 if(answer.action==='answer_text'){
  const problem=titleTextProblem(answer.text??'');
  if(problem==='empty')throw Error('TITLE_TEXT_EMPTY');
  if(problem==='too_long')throw Error('TITLE_TEXT_TOO_LONG');
 }
 const currentAnswer=current.current_answers.find(entry=>entry.question_id===question.question_id&&entry.question_version===question.version&&entry.state==='current');
 const response=await fetcher('/api/agent/v1/intakes/'+encodeURIComponent(current.intake_id)+'/questions/'+encodeURIComponent(question.question_id)+'/ui-answers',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{...workbenchProofHeaders(),'Content-Type':'application/json'},body:JSON.stringify({meta,intake_id:current.intake_id,expected_intake_version:current.version,question_id:question.question_id,question_version:question.version,input_digest:question.input_digest,expected_answer_version:currentAnswer?.version??0,action:answer.action,text:answer.text,choice_id:answer.choice_id,source_message_ref:null})});
 if(!response.ok)throw Error(await readAgentFailure(response));
 return readQuestionAnswer(await response.json());
}
