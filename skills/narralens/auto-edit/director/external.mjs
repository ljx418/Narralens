// Deliberately isolated from project and chat storage. No automatic fallback.
export async function publicSuggestion(input, env=process.env, send=fetch) {
  const {NL_PUBLIC_URL:url,NL_PUBLIC_MODEL:model,NL_PUBLIC_TOKEN:token}=env
  if(!url || !model || !token || input?.approved!==true || input.scope!=='redacted-public'
    || typeof input.summary!=='string' || !input.summary.trim() || input.summary.length>1600
    || /data:|[a-z]:[\\/]|\/mnt\/|file:|https?:/i.test(input.summary)) throw Error('disabled or unapproved')
  const target=new URL(url)
  if(target.protocol!=='https:' || target.username || target.password) throw Error('invalid endpoint')
  const res=await send(target,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({model,messages:[{role:'user',content:input.summary}]})})
  if(!res.ok) throw Error('external request failed')
  const value=(await res.json()).choices?.[0]?.message?.content
  if(typeof value!=='string') throw Error('invalid suggestion')
  return value
}
