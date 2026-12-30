// Release a loaded model when this process is no longer needed. A request is never cut off.
// The same file also refuses to load a model the machine cannot hold without contention.
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'

export const IDLE_MS=300000
export const PRESSURE_IDLE_MS=30000
export const PSI_FULL_AVG10_LIMIT=5
export const MEM_AVAILABLE_FLOOR=1024*1024*1024
export const TICK_MS=5000

export function readPressure({readFile=readFileSync,proc='/proc'}={}){
  let psiFullAvg10=null
  let memAvailableBytes=null
  try{
    const text=String(readFile(proc+'/pressure/memory','utf8'))
    const line=text.split('\n').find(l=>l.startsWith('full '))
    const found=line?/avg10=([0-9.]+)/.exec(line):null
    if(found)psiFullAvg10=Number(found[1])
  }catch{}
  try{
    const text=String(readFile(proc+'/meminfo','utf8'))
    const found=/^MemAvailable:\s+(\d+)\s+kB/m.exec(text)
    if(found)memAvailableBytes=Number(found[1])*1024
  }catch{}
  return {psiFullAvg10,memAvailableBytes}
}

export function underPressure(pressure){
  if(!pressure)return false
  const {psiFullAvg10,memAvailableBytes}=pressure
  if(Number.isFinite(psiFullAvg10)&&psiFullAvg10>PSI_FULL_AVG10_LIMIT)return true
  if(Number.isFinite(memAvailableBytes)&&memAvailableBytes<MEM_AVAILABLE_FLOOR)return true
  return false
}

export function freeVramMiB({run=execFileSync}={}){
  try{
    const out=String(run('nvidia-smi',['--query-gpu=memory.free','--format=csv,noheader,nounits'],
                          {encoding:'utf8'}))
    const values=out.split('\n').map(line=>Number(line.trim())).filter(Number.isFinite)
    return values.length?Math.max(...values):null
  }catch{return null}
}

export function preflight({modelBytes,gpu=false,freeVramMiB:free=null,memAvailableBytes=null,
    headroom=0.05}={}){
  // Refuse rather than compete with another project or silently fall back to a slower path.
  const need=Math.ceil(modelBytes*(1+headroom))
  if(gpu&&Number.isFinite(free)&&free*1024*1024<need){
    return {ok:false,need,reason:'free VRAM '+free+' MiB is below the '
      +Math.ceil(need/1024/1024)+' MiB this model needs'}
  }
  if(!gpu&&Number.isFinite(memAvailableBytes)&&memAvailableBytes<need){
    return {ok:false,need,reason:'MemAvailable '+memAvailableBytes+' bytes is below the '
      +need+' bytes this model needs'}
  }
  return {ok:true,need}
}

export const VRAM_POLL_MS=2000

export function vramNeedBytes(modelBytes,headroom=0.05){
  return Math.ceil(modelBytes*(1+headroom))
}

// Patience, never competition: wait until the memory is genuinely free, then load.
// Off unless waitMs is positive, so the default behaviour stays an immediate refusal.
export async function waitForVram({modelBytes,gpu=false,probe=freeVramMiB,headroom=0.05,waitMs=0,
    pollMs=VRAM_POLL_MS,stableMs=0,now=Date.now,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),
    log=()=>{}}={}){
  if(!gpu||!(waitMs>0))return {ok:true,waited:0,free:null}
  const need=vramNeedBytes(modelBytes,headroom)
  const needMiB=Math.ceil(need/1024/1024)
  const started=now()
  let readySince=null
  for(;;){
    const free=probe()
    // An unreadable reading is not a licence to load; the preflight guard decides.
    if(!Number.isFinite(free))return {ok:true,waited:now()-started,free}
    if(free*1024*1024>=need){
      readySince??=now()
      if(now()-readySince>=stableMs)return {ok:true,waited:now()-started,free}
      if(now()-started>=waitMs)return {ok:false,waited:now()-started,free,need,reason:'unstable VRAM'}
      await sleep(pollMs)
      continue
    }
    readySince=null
    if(now()-started>=waitMs){
      return {ok:false,waited:now()-started,free,need,
        reason:'free VRAM '+free+' MiB is still below the '+needMiB+' MiB this model needs after waiting '+waitMs+' ms'}
    }
    log('waiting for a free VRAM window: '+free+' MiB free, need '+needMiB+' MiB')
    await sleep(pollMs)
  }
}

export function idleLimitMs(pressure,idleMs=IDLE_MS,pressureIdleMs=PRESSURE_IDLE_MS){
  return underPressure(pressure)?pressureIdleMs:idleMs
}

export function createIdleWatchdog({now=Date.now,pressure=readPressure,onExit,idleMs=IDLE_MS,
    pressureIdleMs=PRESSURE_IDLE_MS,tickMs=TICK_MS,setTimer=setInterval,clearTimer=clearInterval}={}){
  let last=now()
  let active=0
  let stopped=false
  let timer=null
  function check(){
    if(stopped||active>0)return false
    let p=null
    try{p=pressure()}catch{p=null}
    if(now()-last<idleLimitMs(p,idleMs,pressureIdleMs))return false
    stopped=true
    if(timer!==null){clearTimer(timer);timer=null}
    onExit(underPressure(p)?'pressure':'idle')
    return true
  }
  return {
    begin(){active++},
    end(){active=Math.max(0,active-1);last=now()},
    touch(){last=now()},
    check,
    start(){
      if(timer===null&&!stopped){
        timer=setTimer(check,tickMs)
        if(timer&&typeof timer.unref==='function')timer.unref()
      }
      return timer
    },
    stop(){stopped=true;if(timer!==null){clearTimer(timer);timer=null}},
    get active(){return active},
    get idleMs(){return now()-last},
  }
}
