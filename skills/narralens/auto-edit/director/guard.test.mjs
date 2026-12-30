// No model, no child process, no file writes. Run with: node guard.test.mjs
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {SYSTEM_PROMPT,NARRATION_PROMPT,auditAnswer,buildPrompt,errorTag,evidenceText,fallbackAnswer,repairPrompt,wantsNarration} from './guard.mjs'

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
assert.doesNotMatch(NARRATION_PROMPT,/如果/)
assert.match(NARRATION_PROMPT,/没有听过声音/)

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

// 明确要求续写或改写旁白才算意图；否定句、时长类改动和普通提问都不算。
const NARRATION_ASKS=['请写三句口语旁白。开场让观众心算七八，不急着答。','帮我写一段中文口播稿','写三句旁白','续写两句旁白','把旁白改写成口语','旁白重写一下','把这句改写成口语',
  '接着写三句','口播稿润色一下','把旁白改成口语','往下写两行文案','把第二句换种说法','把别的旁白改写一下']
for(const text of NARRATION_ASKS){
  assert.equal(wantsNarration(text),true,'应当识别为续写或改写旁白：'+text)
}
const OUTLINE_ASKS=['写三句大纲','请不要写三句旁白','先别帮我写一段旁白','写三句反例','旁白怎么写','拟三段大纲','这段素材里能确认发生了什么？只说你有依据的。','不要续写旁白','旁白不要改写',
  '先别改写旁白','不要改写旁白，保留原样','把第2句改成5秒','第2镜停留3秒','把旁白读一遍','旁白在哪里']
for(const text of OUTLINE_ASKS){
  assert.equal(wantsNarration(text),false,'不应识别为续写或改写旁白：'+text)
}
for(const bad of ['','   ',null,undefined,42,{},[],['续写旁白']]){
  assert.equal(wantsNarration(bad),false,'非文本必须安全返回 false：'+String(bad))
}

// 旁白意图只换任务与结构要求，证据纪律一条不少；默认三句大纲保持原样。
{
  const narration=buildPrompt({mode:'script',brief:'b',history:[],scopeText:'[]',text:'续写两句旁白',idea:true})
  assert.match(narration,/恰好 2 行/)
  assert.match(buildPrompt({text:'续写旁白',idea:true}),/2 至 5 行/)
  assert.match(narration,/不超过30字/)
  assert.match(narration,/承接/)
  assert.doesNotMatch(narration+NARRATION_PROMPT,/写未知/)
  assert.match(narration,/保留影响结论的不确定性/)
  assert.match(narration,/不得断言/)
  assert.match(narration,/不得声称看过画面或已执行操作/)
  assert.ok(!narration.includes('三句有递进关系'),narration)
  assert.ok(!narration.includes('如果…则…'),narration)
  assert.ok(!narration.includes('开场提问'),narration)
  const outline=buildPrompt({mode:'script',brief:'b',history:[],scopeText:'[]',text:'拟三段大纲',idea:true})
  assert.match(outline,/三句有递进关系/)
  assert.ok(!outline.includes('2 至 5 行'),outline)
  const advice=buildPrompt({mode:'food',brief:'b',history:[],scopeText:'[]',text:'续写两句旁白',idea:false})
  assert.match(advice,/如果…则…/)
  assert.ok(!advice.includes('2 至 5 行'),advice)
}

// 口语文案的形状合同：2 至 5 行，每行不超过 30 字。
const GOOD_COPY='先说结论：这件事值得再看一遍。\n再说依据：证据里只有这一段材料。'
assert.equal(auditAnswer(GOOD_COPY,evidence,{narration:true}).ok,true,
  JSON.stringify(auditAnswer(GOOD_COPY,evidence,{narration:true}).unsupported))
assert.equal(auditAnswer('只有一行。',evidence,{narration:true}).ok,false)
assert.equal(auditAnswer('一\n二\n三\n四\n五\n六',evidence,{narration:true}).ok,false)
{
  const over=auditAnswer('短行。\n'+'字'.repeat(31),evidence,{narration:true})
  assert.equal(over.ok,false)
  assert.ok(over.unsupported.some(u=>u.kind==='shape'),JSON.stringify(over.unsupported))
  assert.equal(auditAnswer('短行。\n'+'字'.repeat(30),evidence,{narration:true}).ok,true)
  // 形状合同只在旁白意图下生效，别的回答不受影响。
  assert.equal(auditAnswer('只有一行。',evidence).ok,true)
  assert.equal(auditAnswer('短行。\n'+'字'.repeat(31),evidence).ok,true)
}

// 旁白不放松证据校验；条件句仍然允许，但不再是硬性结构。
{
  const bad=auditAnswer('保留前5秒。\n再听背景音乐。',evidence,{narration:true})
  assert.ok(bad.unsupported.some(u=>u.kind==='quantity'&&u.token==='5秒'),JSON.stringify(bad.unsupported))
  assert.ok(bad.unsupported.some(u=>u.kind==='sensory'&&u.token==='背景音乐'),JSON.stringify(bad.unsupported))
  assert.equal(auditAnswer('如果证据里有现场声，则保留这一段。\n否则按画面取舍。',evidence,{narration:true}).ok,true)
}

// 修复提示按意图走：旁白不再被要求写成条件句，证据问题照样点名。
{
  const shape=repairPrompt([{kind:'shape',token:'行数应为2至5行'}],{narration:true})
  assert.match(shape,/2 至 5 行/)
  assert.match(shape,/不超过30字/)
  assert.match(shape,/承接/)
  assert.match(shape,/保留影响结论的不确定性/)
  assert.ok(!shape.includes('如果…则…'),shape)
  assert.ok(!shape.includes('80字以内'),shape)
  const mixed=auditAnswer('保留前5秒。\n'+'字'.repeat(31),evidence,{narration:true})
  assert.ok(mixed.unsupported.some(u=>u.kind==='quantity'))
  assert.ok(mixed.unsupported.some(u=>u.kind==='shape'))
  const repair=repairPrompt(mixed.unsupported,{narration:true})
  assert.match(repair,/5秒/)
  assert.match(repair,/2 至 5 行/)
  assert.ok(!repair.includes(REQ.text))
  assert.match(repairPrompt([{kind:'sensory',token:'咀嚼声'}]),/如果…则…/)
}

// 确定性提示不得伪称改写过旁白，也必须自己通过证据校验。
{
  const fallback=fallbackAnswer({idea:true,text:'续写两句旁白'})
  assert.match(fallback,/未改写旁白/)
  assert.ok(!fallback.includes('已改写'))
  assert.equal(auditAnswer(fallback,evidence).ok,true)
  assert.equal(auditAnswer(fallback,evidenceText({})).ok,true)
  // 提示只有一行，按形状合同本来就不合格，所以确定性提示不套形状。
  assert.equal(auditAnswer(fallback,evidence,{narration:true}).ok,false)
  assert.equal(fallbackAnswer({idea:true,text:'拟三段大纲'}),
    '这次回答缺少依据，未生成分镜。如果有可引用的材料，可以选中出处再试。')
}

// 无模型回归：agent.mjs 必须真的把意图接进审计、修复与回执，且不加载模型。
{
  const here=dirname(fileURLToPath(import.meta.url))
  const source=readFileSync(join(here,'agent.mjs'),'utf8')
  assert.match(source,/wantsNarration/)
  assert.match(source,/narration,unsupported/)
  assert.match(source,/auditAnswer\(text,evidence,\{narration,count,shape\}\)/)
  assert.match(source,/auditAnswer\(second,evidence,\{narration,count,shape\}\)/)
  assert.match(source,/repairPrompt\(audit\.unsupported,\{narration,count,shape\}\)/)
  assert.match(source,/audit=auditAnswer\(text,evidence\)/)
  assert.match(source,/fallbackAnswer\(req\)/)
}

console.log('guard.test.mjs: narration checks passed')

const pop='华为约21.3万人，另一家约8.9万人'
assert.equal(auditAnswer('二十一万三千人',pop).ok,true)
assert.equal(auditAnswer('八万九千人',pop).ok,true)
assert.equal(auditAnswer('三千人',pop).ok,false)
assert.equal(auditAnswer('二十一万三千人','三千人').ok,false)
assert.equal(auditAnswer('二十一万三千人','').ok,false)
assert.equal(auditAnswer('二十一万三千人','21.3万个').ok,false)

assert.equal(auditAnswer('二十一万三千人','约21.3万员工').ok,true)
assert.equal(auditAnswer('二十一万三千人','约21.3万名员工').ok,true)
assert.equal(auditAnswer('二十一万三千人','约21.3万次').ok,false)

assert.equal(auditAnswer('一二人','两人').ok,false)
assert.equal(auditAnswer('一二人','12人').ok,true)
assert.equal(auditAnswer('八万一千九百人','8.19万人').ok,true)
assert.equal(auditAnswer('一万零三人','10003人').ok,true)

{
  const text='只写四行口语旁白，每行一句不超过三十字，从一封邮件开始，第三行给出反例，结尾追问。不要标题和编号。'
  assert.ok(wantsNarration(text))
  assert.equal(wantsNarration('先别写四行旁白'),false)
  assert.match(buildPrompt({text,idea:true}),/恰好 4 行/)
  const options={narration:true,count:4}
  const check=auditAnswer('甲\n乙\n丙','',options)
  assert.equal(check.ok,false)
  assert.match(repairPrompt(check.unsupported,options),/恰好 4 行/)
}

import {discussionShape} from './guard.mjs'
{
  const req={idea:true,discussion:true,text:'只讨论，给一句具体的假设反例。'}
  const shape=discussionShape(req)
  assert.deepEqual(shape,{single:true,hypothetical:true})
  assert.doesNotMatch(buildPrompt(req),/三句有递进|如果…则/)
  assert.match(buildPrompt(req),/只答一句/)
  for(const text of ['若提早交稿，则能下班。','假设交了稿。又来一份。','假设早交稿，\n又来一份','假设多花了90分钟。']){
    assert.equal(auditAnswer(text,'',{shape}).ok,false,text)
  }
  assert.ok(auditAnswer('假设刚合上电脑，同事又发来一份稿子。','',{shape}).ok)
  assert.match(repairPrompt([],{shape}),/只答一句/)
  assert.equal(discussionShape({...req,discussion:false}),null)
  assert.equal(discussionShape({...req,text:'改写旁白'}),null)
}
