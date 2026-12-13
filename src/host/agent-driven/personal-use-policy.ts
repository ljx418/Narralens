import type {RevisionStore} from '../projects/revision-store.js';
import {registeredExecutionPlanMatches} from '../creative/execution-profile.js';
import {canonicalDigest} from '../creative/digest.js';
/** Host-held fixed profile, never a client waiver or commercial-rights upgrade. */
export function personalLocalUse(revisions:RevisionStore,project:string,run:string):boolean{
 return revisions.compose(db=>{
  const row=db.prepare(`SELECT r.template_id,r.template_version,r.run_scope_digest,r.scope_json,p.plan_json,p.run_scope_digest AS plan_scope
   FROM cp_a0_run r JOIN cp_a0_plan_version p ON p.project_id=r.project_id AND p.run_id=r.run_id AND p.plan_version=r.current_plan_version
   WHERE r.project_id=? AND r.run_id=?`).get(project,run);
  if(!row||!['personal-short-film','personal-research-film'].includes(String(row.template_id))||row.template_version!==1||row.run_scope_digest!==row.plan_scope)return false;
  try{const scope=JSON.parse(String(row.scope_json));return canonicalDigest(scope)===row.run_scope_digest&&registeredExecutionPlanMatches(JSON.parse(String(row.plan_json)),scope);}catch{return false;}
 });
}
