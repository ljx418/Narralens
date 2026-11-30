import type {Decision,Intake,Meta} from '../contracts/agent-driven-types.js';
import {validateAgentDefinition} from '../contracts/agent-workbench-validator.js';
import {workbenchProofHeaders} from './workbench-session.js';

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
 if(!response.ok)throw Error('INTAKE_CONFIRMATION_UNVERIFIED');
 const decision=validateAgentDefinition<Decision>('Decision',await response.json());
 if(decision.intake_id!==current.intake_id||decision.intake_version!==current.version||decision.brief_sha256!==current.brief_sha256||decision.choice!=='confirm_brief')throw Error('INTAKE_CONFIRMATION_MISMATCH');
 return decision;
}
