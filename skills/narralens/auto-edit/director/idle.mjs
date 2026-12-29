// Release a loaded model when this process is no longer needed. A request is never cut off.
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
