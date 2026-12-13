/** Creative source-package DTO; shared without a contracts-to-Host dependency. */
interface Statement {text:string;conversation_evidence:string}
export interface ConversationVideoBrief {
 format:'narralens.conversation-video-brief@1';title:string|null;
 intent:{central_question:string|null;audience:string|null;takeaway:string|null;tone:string|null;target_duration_seconds:number|null};
 user_voice:{positions:Statement[];experiences:Statement[];keep_phrases:string[]};
 materials:{id:string;text:string;origin:'user'|'assistant'|'external';kind:'fact'|'opinion'|'example'|'source_excerpt'|'hypothesis';verification:'unverified'|'source_provided';source_urls:string[];conversation_evidence:string|null}[];
 decisions:{text:string;status:'user_confirmed'|'proposed'|'unresolved';conversation_evidence:string|null}[];
 constraints:{must_keep:string[];must_avoid:string[];visual_preferences:string[];voice_intent:string|null};
 draft:{outline:{heading:string;point:string;material_ids:string[]}[];script:string|null};open_questions:string[];
 coverage:{scope:'visible_conversation_only';limitations:string[];omitted_private_details:string[]};
}
