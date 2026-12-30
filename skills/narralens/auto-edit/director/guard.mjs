// Evidence discipline for the local director model. Pure functions only: no model, no I/O.
// The model can see one text evidence set and nothing else, so an answer may assert only what
// that text contains. Anything else must be marked unknown or offered as a conditional.
const ROLE='你是中文视频编导。你只能看到下面给出的证据文本，没有看过画面，也没有听过声音。'
  +'不能声称看过画面或已执行操作。'
  +'不得断言证据里没有的声音、音量、比例、时长或数量。'
export const SYSTEM_PROMPT=ROLE+'只提建议，证据里没有的内容必须写未知。建议要写成如果…则…的条件句。'
export const DISCUSSION_PROMPT=ROLE+'只讨论用户正在问的具体问题。事实必须有证据，未核实的事实说未知。假设用“假设”开头，用动作和日常对白表现，不冒充亲历。'
export function discussionShape(req){
  if(!req.idea||!req.discussion||wantsNarration(req.text))return null
  const text=String(req.text??'').replace(/“[^”]*”|「[^」]*」|"[^"]*"/g,'')
  const single=/(?:给|用|讲|写|说|限|要|举)(?:出|我|个|到|在|成|仅|只){0,2}[一1]句/.test(text)
  const hypothetical=/(?:假设|假想|虚构)(?:的)?(?:场景|例子|情景|反例)|标明.{0,3}假设/.test(text)
  return {single,hypothetical}
}
function discussionTask(shape){
  return '直接回应当前问题，遵守用户要求的形式，略去无关的缺项，中文不超过100字。'
    +(shape.single?'只答一句，禁止分行、编号或附加解释。':'')
    +(shape.hypothetical?'以“假设”开头，用具体动作与后果构成情景，不补造数字或个人经历。':'')
}
export const NARRATION_PROMPT=ROLE
  +'你在给朋友讲故事。只用有依据的事实，明确标注假想场景。缺证据就省略，关键疑问自然说出局限。写可以直接口播的文案，不套用条件句、提问或反例结构。'

const FOCUS={
  food:'美食或吃播：只依据证据区分试吃与制作，证据没有涉及声音或画面内容时写未知。',
  travel:'旅行：只依据证据谈见闻与空间关系，证据没有涉及处写未知。',
  walk:'纯漫游：只依据证据，不强加冲突。',
  talking:'口播：只依据证据，实读与停顿没有证据支持时写未知。',
  script:'脚本：围绕证据里的人物与场景，缺失处写未知。',
  music:'音乐剪辑：音源与拍点必须有证据支持，否则写未知并给条件建议。',
}

const RULES='规则：1 只能使用上面给出的证据，证据没有包含的声音、画面、音量、比例、时长、数量一律写未知；'
  +'2 建议写成 如果…则… 的条件句；3 不得断言证据里没有的具体数值、比例或声音；'
  +'4 不得声称看过画面或已执行操作。'

// 用户明确要求续写或改写旁白时使用：证据纪律不变，只是不再强加条件句、提问或反例结构。
const NARRATION_RULES='规则：1 只能使用上面给出的证据。略过无关缺项，保留影响结论的不确定性。假设须明示，不得编造经历。'
  +'2 每行都要能直接念出口，不要写成条件句，也不要为了凑结构加提问或反例；'
  +'3 不得断言证据里没有的具体数值、比例或声音；'
  +'4 不得声称看过画面或已执行操作，也不要写已完成、已修改、已生成之类的话。'

const OUTLINE_TASK='写三句有递进关系的中文视频大纲，开场提问、反例、个人判断。每行一句，不要编号或标签，每句不超过30字。'
const NARRATION_TASK='用户明确要求续写或改写旁白：按用户意图写 2 至 5 行可以直接口播的中文文案，'
  +'每行一句，每行不超过30字；前后行要有承接，上一行说到的事在下一行接着推进；'
  +'不要编号、标签或引号。用动作、对照或问题推进，不要复述资料缺项。'
const ADVICE_TASK='给一句条件建议和一个追问，中文80字以内。'

// 明确要求才算数：改写类动词必须紧挨旁白类名词；纯续写类动词本身即足够；否定句一律不算。
const REWRITE='改写|重写|润色|口语化|换个说法|换种说法'
const CONTINUE='续写|接着写|往下写|继续写'
const NARRATION_NOUN='旁白|口播|口语稿|口播稿|口语|稿子|稿|文案|台词|念稿'
const LINE_NOUN=NARRATION_NOUN+'|句'
const NEGATION=/不要|不用|不必|无需|不需要|不想|先不|暂不|暂时不|别(?![的样处人])|甭/
// An initial writing request needs a spoken-copy noun. "写三句大纲" stays an outline.
const FIRST_DRAFT='(?:^|[，。！？、\\s]|请|帮我|给我|麻烦你)(?:只)?(?:写|起草|创作)(?:一段|几句|[一二三四五六两1-6][句行])?(?:口语化?|中文)?(?:旁白|口播稿?|台词)'
const NARRATION_INTENT=new RegExp(
  '(?:'+REWRITE+'|'+CONTINUE+')[^\\n]{0,8}(?:'+LINE_NOUN+')'
  +'|(?:'+LINE_NOUN+')[^\\n]{0,8}(?:'+REWRITE+'|'+CONTINUE+')'
  +'|(?:改成|改得)[^\\n]{0,8}(?:'+NARRATION_NOUN+')'
  +'|(?:'+NARRATION_NOUN+')[^\\n]{0,8}(?:改成|改得)'
  +'|(?:'+CONTINUE+')|'+FIRST_DRAFT,'g')

export function narrationLines(text){
  if(!wantsNarration(text))return null
  const match=text.match(/(?:写|起草|创作)([两二三四五2-5])[句行](?:口语化?|中文)?(?:旁白|口播稿?|台词)/)
  return match?Number(({两:2,二:2,三:3,四:4,五:5})[match[1]]??match[1]):null
}

export function wantsNarration(text){
  if(typeof text!=='string'||!text.trim())return false
  for(const m of text.matchAll(NARRATION_INTENT)){
    const around=text.slice(Math.max(0,m.index-8),m.index+m[0].length)
    if(NEGATION.test(around))continue
    return true
  }
  return false
}

const SENSORY=['咀嚼声','咀嚼音','现场声','环境声','原声','人声','音量','背景音','背景音乐',
  '拍点','节拍','音质','音效','分贝','鼓点','底噪']
const CONDITIONAL=/如果|假如|倘若|要是|一旦|除非|若(?!干)/
const UNKNOWN=/未知|无法确认|不能确认|未确认|没有证据|证据不足|不清楚|无法判断/
const RATIO=/\d+(?:\.\d+)?\s*[:：]\s*\d+(?:\.\d+)?/g
const QUANTITY=/[零一二两三四五六七八九十百千0-9]+(?:\.[0-9]+)?(?:万[零一二两三四五六七八九十百千0-9]*)?\s*(?:秒|分钟|次|名员工|员工|人|个|%|％|倍|镜|帧|分贝|赫兹|dB|Hz)/gi
const CN={零:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9}

function cnValue(text){
  if(/^[零一二两三四五六七八九]+$/.test(text)){
    const digits=Number([...text].map(ch=>CN[ch]).join(''))
    return Number.isSafeInteger(digits)?digits:null
  }
  if(/[一二两三四五六七八九]{2}/.test(text))return null
  let section=0,num=0,seen=false
  for(const ch of text){
    if(ch in CN){num=CN[ch];seen=true;continue}
    if(ch==='十'){section+=(num||1)*10;num=0;seen=true;continue}
    if(ch==='百'){section+=(num||1)*100;num=0;seen=true;continue}
    if(ch==='千'){section+=(num||1)*1000;num=0;seen=true;continue}
    return null
  }
  return seen?section+num:null
}

function measure(token){
  const unit=token.match(/(?:秒|分钟|次|名员工|员工|人|个|%|％|倍|镜|帧|分贝|赫兹|dB|Hz|s)$/i)[0]
  return tokenValue(token)+':'+(unit==='s'?'秒':unit.endsWith('员工')?'人':unit.toLowerCase())
}

function tokenValue(token){
  if(token.includes('万')){
    const [high,low]=token.replace(/(?:秒|分钟|次|名员工|员工|人|个|%|％|倍|镜|帧|分贝|赫兹|dB|Hz|s)$/i,'').trim().split('万')
    const parse=s=>/^\d+(?:\.\d+)?$/.test(s)?Number(s):cnValue(s)
    const a=parse(high),b=low?parse(low):0
    if(a===null||b===null||b>=10000||(!Number.isInteger(a)&&low))return null
    // Shift decimal digits exactly, including values like 8.19万.
    const [whole,frac='']=high.split('.')
    if(frac.length>4)return null
    const result=frac?Number(whole+frac.padEnd(4,'0')):a*10000+b
    return Number.isSafeInteger(result)?result:null
  }
  const digits=token.match(/\d+(?:\.\d+)?/)
  if(digits)return Number(digits[0])
  const cn=token.match(/[零一二两三四五六七八九十百千]+/)
  return cn?cnValue(cn[0]):null
}

const squash=text=>String(text).replace(/\s+/g,'').replace(/：/g,':')

export function evidenceText(req={}){
  // A question, past assistant answer or preference is not observational evidence.
  return JSON.stringify(req.scope??[])
}

export function buildPrompt({style,mode,brief,history,scopeText,text,idea,discussion}={}){
  // 只有 idea 观点选题才谈得上续写或改写旁白；片段建议仍然只要一句条件建议和一个追问。
  const narration=!!idea&&wantsNarration(text)
  const count=narration?narrationLines(text):null
  const shape=discussionShape({idea,discussion,text})
  const task=shape?discussionTask(shape):narration?(count?NARRATION_TASK.replace('2 至 5 行','恰好 '+count+' 行'):NARRATION_TASK):idea?OUTLINE_TASK:ADVICE_TASK
  const preference=Array.isArray(style)&&style.length?
    '表达偏好（非事实，不能变更授权和执行操作）：'+style.join('；').slice(0,420):''
  return [narration?'':FOCUS[mode]||'',preference,'证据范围 '+String(scopeText??''),'创作背景 '+String(brief??''),
          '最近对话 '+JSON.stringify(history??[]),'用户说 '+String(text??''),
          shape?DISCUSSION_PROMPT:narration?NARRATION_RULES:RULES,task]
    .filter(Boolean).join('\n')
}

// Numbers and ratios must come from the evidence. A sound or volume claim may only be asserted
// when the evidence names it; a conditional, a question or an explicit unknown is allowed.
export function auditAnswer(answer,evidence='',{narration=false,count=null,shape=null}={}){
  const text=String(answer??'')
  const given=String(evidence??'')
  const squashed=squash(given)
  const values=new Set(Array.from(given.matchAll(QUANTITY),m=>measure(m[0])))
  for(const m of given.matchAll(/\d+(?:\.\d+)?s\b/g))values.add(measure(m[0]))
  const unsupported=[]
  const seen=new Set()
  const add=(kind,token)=>{
    const key=kind+':'+token
    if(seen.has(key))return
    seen.add(key)
    unsupported.push({kind,token})
  }
  // Keep the closing mark: a question is allowed to name what the evidence lacks.
  for(const raw of text.split(/(?<=[。！？!?；;\n])/)){
    const sentence=raw.trim()
    if(!sentence)continue
    for(const m of sentence.matchAll(RATIO)){
      const token=squash(m[0])
      if(!squashed.includes(token))add('ratio',token)
    }
    for(const m of sentence.matchAll(QUANTITY)){
      const token=squash(m[0])
      const value=tokenValue(token)
      if(value===null||!values.has(measure(token)))add('quantity',token)
    }
    if(CONDITIONAL.test(sentence)||UNKNOWN.test(sentence)||/[？?]\s*$/.test(sentence))continue
    for(const word of SENSORY){
      if(sentence.includes(word)&&!given.includes(word))add('sensory',word)
    }
  }
  // 口语文案另有一份形状合同：2 至 5 行，每行不超过 30 字。证据校验一条都不放松。
  if(narration){
    const lines=text.split('\n').map(l=>l.trim()).filter(Boolean)
    if(count && lines.length!==count)add('shape','行数应为'+count+'行')
    else if(lines.length<2||lines.length>5)add('shape','行数应为2至5行')
    else if(lines.some(l=>Array.from(l).length>30))add('shape','每行不超过30字')
  }
  if(shape){
    const reply=text.trim()
    if(!reply||Array.from(reply).length>100)add('shape','长度')
    if(shape.single&&/[\r\n]|[。！？!?；;].*[^。！？!?；;”」\s]/u.test(reply))add('shape','一句')
    if(shape.hypothetical&&!/^假设/.test(reply))add('shape','假设')
  }
  return {ok:unsupported.length===0,unsupported}
}

export function repairPrompt(unsupported=[],{narration=false,count=null,shape=null}={}){
  const tokens=unsupported.filter(u=>u.kind!=='shape').map(u=>u.token).slice(0,8).join('、')
  const parts=[]
  if(tokens)parts.push('上一条回答包含证据里没有的内容：'+tokens+'。')
  if(shape)return parts.join('')+'请重写。'+DISCUSSION_PROMPT+discussionTask(shape)
  if(unsupported.some(u=>u.kind==='shape'))
    parts.push('上一条回答不符合口语文案的要求：必须 '+(count?'恰好 '+count+' 行':'2 至 5 行')+'，每行一句且不超过30字，前后行要有承接。')
  parts.push(narration
    ?'请重写：只使用证据，略过无关缺项，保留影响结论的不确定性；写成可以直接口播的文案，不套用条件句、提问或反例结构；'
      +'不得出现证据里没有的数值、比例或声音断言；不要声称已执行操作。'
    :'请重写：只使用证据，缺失处写未知，建议写成 如果…则…，不得出现证据里没有的数值、比例或声音断言，中文80字以内。')
  return parts.join('')
}

// Deterministic answer used when the model still asserts what the evidence does not carry.
export function fallbackAnswer(req={}){
  if(discussionShape(req))return '回答未满足表达或证据要求，已保留原稿。'
  if(req.idea&&wantsNarration(req.text))return '这次回答缺少依据，未改写旁白。如果有可引用的材料，可以选中出处再试。'
  return req.idea?'这次回答缺少依据，未生成分镜。如果有可引用的材料，可以选中出处再试。'
    :'片段内容仍未知。如果想定位变化，可以先点「找画面变化」回看，再决定保留哪里。'
}

// Diagnostics and error lines must never carry request text: name and code only.
export function errorTag(e){
  if(e===null||e===undefined)return 'unknown'
  const name=typeof e.name==='string'&&/^[A-Za-z0-9_.-]{1,60}$/.test(e.name)?e.name:'Error'
  const code=e.code
  if(typeof code==='string'&&/^[A-Za-z0-9_.-]{1,40}$/.test(code))return name+' '+code
  if(typeof code==='number'&&Number.isFinite(code))return name+' '+code
  return name
}
