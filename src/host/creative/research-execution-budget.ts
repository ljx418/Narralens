/** Host policy selected from the persisted, validated Run, never from media input.
 * A new research grant covers bounded long-form work; existing grants are immutable.
 * Cancellation, leases, expiry and source/rights fences remain authoritative. */
export const RESEARCH_RENDER_TIMEOUT_MS=3*60*60*1000;
export const RESEARCH_AUTHORIZATION_TTL_SECONDS=8*60*60;
export function renderTimeoutForTemplate(template:string|undefined,override?:number):number{
 return override??(template==='personal-research-film'?RESEARCH_RENDER_TIMEOUT_MS:30*60*1000);
}
export function authorizationTtlForTemplate(template:string,override?:number):number{
 return override??(template==='personal-research-film'?RESEARCH_AUTHORIZATION_TTL_SECONDS:60*60);
}
