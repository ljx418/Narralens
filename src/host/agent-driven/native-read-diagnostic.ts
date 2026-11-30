/** Private diagnostics only: no messages, paths, requests, credentials or source bytes. */
export function nativeReadFailureDiagnostic(error:unknown){
 const codes:string[]=[],names:string[]=[],frames:string[]=[];
 const seen=new Set<unknown>(),pending:unknown[]=[error];
 while(pending.length&&seen.size<8){
  const value=pending.shift();if(!value||typeof value!=='object'||seen.has(value))continue;seen.add(value);
  const item=value as {name?:unknown;code?:unknown;stack?:unknown;cause?:unknown;errors?:unknown;cleanup_errors?:unknown};
  if(typeof item.name==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(item.name))names.push(item.name);
  if(typeof item.code==='string'&&/^[A-Z][A-Z0-9_]{0,79}$/.test(item.code))codes.push(item.code);
  if(typeof item.stack==='string')for(const line of item.stack.split('\n').slice(1,9)){
   const frame=line.match(/(?:^|\/)([A-Za-z0-9_-]{1,80}\.(?:ts|js|mjs):[0-9]{1,8}:[0-9]{1,8})\)?$/)?.[1];
   if(frame&&frames.length<8)frames.push(frame);
  }
  if(item.cause)pending.push(item.cause);
  if(Array.isArray(item.errors))pending.push(...item.errors.slice(0,4));
  if(Array.isArray(item.cleanup_errors))pending.push(...item.cleanup_errors.slice(0,4));
 }
 return {error_names:[...new Set(names)],error_codes:[...new Set(codes)],source_frames:[...new Set(frames)]};
}
