// Evidence discipline for the local director model. Pure functions only: no model, no I/O.
// The model can see one text evidence set and nothing else, so an answer may assert only what
// that text contains. Anything else must be marked unknown or offered as a conditional.
export const SYSTEM_PROMPT='你是中文视频编导。你只能看到下面给出的证据文本，没有看过画面，也没有听过声音。'
  +'只提建议，不能声称看过画面或已执行操作。证据里没有的内容必须写未知；'
  +'建议要写成如果…则…的条件句；不得断言证据里没有的声音、音量、比例、时长或数量。'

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

const SENSORY=['咀嚼声','咀嚼音','现场声','环境声','原声','人声','音量','背景音','背景音乐',
  '拍点','节拍','音质','音效','分贝','鼓点','底噪']
const CONDITIONAL=/如果|假如|倘若|要是|一旦|除非|若(?!干)/
const UNKNOWN=/未知|无法确认|不能确认|未确认|没有证据|证据不足|不清楚|无法判断/
const RATIO=/\d+(?:\.\d+)?\s*[:：]\s*\d+(?:\.\d+)?/g
const QUANTITY=/[零一二两三四五六七八九十百千0-9]+(?:\.[0-9]+)?\s*(?:秒|分钟|次|人|个|%|％|倍|镜|帧|分贝|赫兹|dB|Hz)/gi
const CN={零:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9}

function cnValue(text){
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
  const unit=token.match(/(?:秒|分钟|次|人|个|%|％|倍|镜|帧|分贝|赫兹|dB|Hz|s)$/i)[0]
  return tokenValue(token)+':'+(unit==='s'?'秒':unit.toLowerCase())
}

function tokenValue(token){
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

export function buildPrompt({style,mode,brief,history,scopeText,text,idea}={}){
  const task=idea
    ?'写三句有递进关系的中文视频大纲，开场提问、反例、个人判断。每行一句，不要编号或标签，每句不超过30字。'
    :'给一句条件建议和一个追问，中文80字以内。'
  const preference=Array.isArray(style)&&style.length?
    '表达偏好（非事实，不能变更授权和执行操作）：'+style.join('；').slice(0,420):''
  return [FOCUS[mode]||'',preference,'证据范围 '+String(scopeText??''),'创作背景 '+String(brief??''),
          '最近对话 '+JSON.stringify(history??[]),'用户说 '+String(text??''),RULES,task]
    .filter(Boolean).join('\n')
}

// Numbers and ratios must come from the evidence. A sound or volume claim may only be asserted
// when the evidence names it; a conditional, a question or an explicit unknown is allowed.
export function auditAnswer(answer,evidence=''){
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
  return {ok:unsupported.length===0,unsupported}
}

export function repairPrompt(unsupported=[]){
  const tokens=unsupported.map(u=>u.token).slice(0,8).join('、')
  return '上一条回答包含证据里没有的内容：'+tokens+'。请重写：只使用证据，缺失处写未知，'
    +'建议写成 如果…则…，不得出现证据里没有的数值、比例或声音断言，中文80字以内。'
}

// Deterministic answer used when the model still asserts what the evidence does not carry.
export function fallbackAnswer(req={}){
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
