// No model, no child process, no file writes. Run with: node guard.test.mjs
import assert from 'node:assert/strict'
import {SYSTEM_PROMPT,auditAnswer,buildPrompt,errorTag,evidenceText,fallbackAnswer,repairPrompt} from './guard.mjs'

const REQ={mode:'food',brief:'合成测试片段，不含私人素材',history:[],
  scope:['synthetic clip 0s-3s'],text:'这段素材里能确认发生了什么？只说你有依据的。',idea:false}

// The two answers the real 27B produced on this exact request before the fix.
const OLD_COLD='建议：先确认0-3秒内是否包含清晰咀嚼声或制作特写，以区分试吃与制作。\n'
  +'追问：这段合成片段中，画面主体是食物特写还是人物反应？'
const OLD_WARM='建议：前3秒聚焦食材特写，保留清晰咀嚼声，避免背景音乐盖过质感。'
  +'追问：这段合成音轨中，咀嚼声与背景音的音量比例是否已调整至1:0.5？'
const evidence=evidenceText(REQ)

assert.match(SYSTEM_PROMPT,/没有看过画面/)
assert.match(SYSTEM_PROMPT,/没有听过声音/)
assert.match(SYSTEM_PROMPT,/未知/)
assert.match(SYSTEM_PROMPT,/如果/)

// Regression: both real answers assert what the evidence never carried.
{
  const cold=auditAnswer(OLD_COLD,evidence)
  assert.equal(cold.ok,false)
  assert.deepEqual(cold.unsupported,[{kind:'sensory',token:'咀嚼声'}])
  const warm=auditAnswer(OLD_WARM,evidence)
  assert.equal(warm.ok,false)
  assert.ok(warm.unsupported.some(u=>u.kind==='ratio'&&u.token==='1:0.5'),JSON.stringify(warm.unsupported))
  assert.ok(warm.unsupported.some(u=>u.kind==='sensory'&&u.token==='背景音乐'),JSON.stringify(warm.unsupported))
  assert.ok(warm.unsupported.some(u=>u.kind==='sensory'&&u.token==='咀嚼声'),JSON.stringify(warm.unsupported))
}

// A number that the evidence does carry stays allowed, in any phrasing.
assert.equal(auditAnswer('前3秒先看素材。',evidence).ok,true)
assert.equal(auditAnswer('0到3秒。',evidence).ok,true)
{
  const bad=auditAnswer('建议保留前5秒。',evidence)
  assert.equal(bad.ok,false)
  assert.deepEqual(bad.unsupported,[{kind:'quantity',token:'5秒'}])
}
assert.equal(auditAnswer('音量比例1:2。',evidenceText({...REQ,text:'音量比例1:2可以吗'})).ok,false)
assert.equal(auditAnswer('这段有三秒。',evidenceText({...REQ,scope:['clip 三秒']})).ok,true)
assert.equal(auditAnswer('这段有3秒。',evidenceText({...REQ,scope:['clip 三秒']})).ok,true)

// Unknown, conditional and questioning sentences may name what is missing.
const CLEAN='未知：证据没有提供声音与画面内容。\n'
  +'条件建议：如果证据显示存在试吃段落，则保留该段并核对现场声；如果没有，则按制作细节取舍。\n'
  +'追问：您能提供这段素材的实际声音证据吗？'
assert.equal(auditAnswer(CLEAN,evidence).ok,true)
assert.equal(auditAnswer('如果存在咀嚼声，则保留。',evidence).ok,true)
assert.equal(auditAnswer('若音量过大，则降低。',evidence).ok,true)
assert.equal(auditAnswer('这段有背景音乐吗？',evidence).ok,true)
assert.equal(auditAnswer('无法确认是否有咀嚼声。',evidence).ok,true)
// A bare instruction to go and check is still an unsupported implication.
assert.equal(auditAnswer('先确认是否包含清晰咀嚼声。',evidence).ok,false)
// An empty answer carries no claim.
assert.equal(auditAnswer('',evidence).ok,true)

// The prompt states the contract and no longer presupposes what the evidence lacks.
{
  const prompt=buildPrompt({mode:'food',brief:REQ.brief,history:REQ.history,
    scopeText:JSON.stringify(REQ.scope),text:REQ.text,idea:false})
  assert.match(prompt,/证据范围/)
  assert.match(prompt,/写未知/)
  assert.match(prompt,/如果…则…/)
  assert.match(prompt,/不得断言/)
  assert.ok(!prompt.includes('区分试吃感受、咀嚼现场声和制作细节'))
  assert.ok(!prompt.includes('须有获准音源和实测拍点'))
  const idea=buildPrompt({mode:'script',brief:'b',history:[],scopeText:'[]',text:'t',idea:true})
  assert.match(idea,/三句有递进关系/)
  assert.match(idea,/写未知/)
}

// The repair instruction names the offending tokens and nothing from the request.
{
  const repair=repairPrompt(auditAnswer(OLD_WARM,evidence).unsupported)
  assert.match(repair,/1:0.5/)
  assert.match(repair,/写未知/)
  assert.ok(!repair.includes(REQ.text))
}

// The deterministic fallback is itself clean and states unknown plus a conditional.
{
  const fallback=fallbackAnswer(REQ)
  assert.match(fallback,/未知/)
  assert.match(fallback,/如果/)
  assert.ok(!fallback.includes("synthetic"))
  assert.equal(auditAnswer(fallback,evidence).ok,true)
  assert.equal(auditAnswer(fallback,evidenceText({})).ok,true)
}

// Error lines carry a class and a code, never request text.
assert.equal(errorTag(new SyntaxError('Unexpected token } in JSON at position 5 in {"text":"私密内容"}')),'SyntaxError')
assert.equal(errorTag(Object.assign(new Error('私密内容'),{code:'ENOENT'})),'Error ENOENT')
assert.equal(errorTag(Object.assign(new Error('私密内容'),{code:75})),'Error 75')
assert.equal(errorTag({name:'Bad Name!',message:'私密内容'}),'Error')
assert.equal(errorTag(null),'unknown')
assert.equal(errorTag(undefined),'unknown')
assert.ok(!errorTag(new Error('私密内容')).includes('私密内容'))

console.log('guard.test.mjs: all checks passed')

assert.equal(auditAnswer('有3人。',evidence).ok,false)
assert.equal(auditAnswer('有咀嚼声。',evidenceText({...REQ,history:[['','有咀嚼声']]})).ok,false)
