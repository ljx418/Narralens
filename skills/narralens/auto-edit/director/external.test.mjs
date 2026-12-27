import assert from 'node:assert/strict'
import {publicSuggestion} from './external.mjs'
const env={NL_PUBLIC_URL:'https://example.invalid/chat',NL_PUBLIC_MODEL:'test',NL_PUBLIC_TOKEN:'test'}
const draft={approved:true,scope:'redacted-public',summary:'从早高峰切入',history:'excluded'}
await assert.rejects(publicSuggestion(draft,{}))
await assert.rejects(publicSuggestion({...draft,approved:false},env))
await assert.rejects(publicSuggestion({...draft,summary:'file:///private'},env))
assert.equal(await publicSuggestion(draft,env,async (_,req)=>{
  assert(!req.body.includes('excluded'))
  return Response.json({choices:[{message:{content:'ok'}}]})
}),'ok')
