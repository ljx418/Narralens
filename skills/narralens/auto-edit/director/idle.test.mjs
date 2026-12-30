// Fake clock, no model, no child process. Run with: node idle.test.mjs
import assert from 'node:assert/strict'
import {createIdleWatchdog,freeVramMiB,idleLimitMs,preflight,readPressure,underPressure,
        waitForVram,vramNeedBytes,
        IDLE_MS,PRESSURE_IDLE_MS,PSI_FULL_AVG10_LIMIT,MEM_AVAILABLE_FLOOR,VRAM_POLL_MS} from './idle.mjs'

assert.equal(IDLE_MS,300000)
assert.equal(PRESSURE_IDLE_MS,30000)
assert.equal(PSI_FULL_AVG10_LIMIT,5)
assert.equal(MEM_AVAILABLE_FLOOR,1073741824)

const files={
  '/proc/pressure/memory':'some avg10=1.20 avg60=0.00 avg300=0.00 total=1\n'
    +'full avg10=7.50 avg60=0.10 avg300=0.01 total=2\n',
  '/proc/meminfo':'MemTotal:       16250544 kB\nMemAvailable:    1532132 kB\n',
}
const read=(path)=>{
  if(!(path in files))throw Object.assign(new Error('missing'),{code:'ENOENT'})
  return files[path]
}
const measured=readPressure({readFile:read})
assert.equal(measured.psiFullAvg10,7.5)
assert.equal(measured.memAvailableBytes,1532132*1024)
assert.deepEqual(readPressure({readFile:()=>{throw new Error('no proc')}}),
                 {psiFullAvg10:null,memAvailableBytes:null})

assert.equal(underPressure(null),false)
assert.equal(underPressure({psiFullAvg10:null,memAvailableBytes:null}),false)
assert.equal(underPressure({psiFullAvg10:PSI_FULL_AVG10_LIMIT,memAvailableBytes:MEM_AVAILABLE_FLOOR}),false)
assert.equal(underPressure({psiFullAvg10:PSI_FULL_AVG10_LIMIT+0.01,memAvailableBytes:MEM_AVAILABLE_FLOOR}),true)
assert.equal(underPressure({psiFullAvg10:0,memAvailableBytes:MEM_AVAILABLE_FLOOR-1}),true)
assert.equal(idleLimitMs({psiFullAvg10:0,memAvailableBytes:MEM_AVAILABLE_FLOOR}),IDLE_MS)
assert.equal(idleLimitMs({psiFullAvg10:9,memAvailableBytes:MEM_AVAILABLE_FLOOR}),PRESSURE_IDLE_MS)

const CALM={psiFullAvg10:0,memAvailableBytes:8*1024*1024*1024}
const HOT={psiFullAvg10:9,memAvailableBytes:8*1024*1024*1024}
const STARVED={psiFullAvg10:0,memAvailableBytes:MEM_AVAILABLE_FLOOR-1}

function harness(pressureValue=CALM){
  let t=0
  const exits=[]
  const timers=[]
  const watchdog=createIdleWatchdog({
    now:()=>t,
    pressure:()=>pressureValue,
    onExit:reason=>exits.push(reason),
    setTimer:(fn,ms)=>{
      const handle={fn,ms,unrefed:false,cleared:false,unref(){handle.unrefed=true;return handle}}
      timers.push(handle)
      return handle
    },
    clearTimer:handle=>{handle.cleared=true},
  })
  return {watchdog,exits,timers,advance:(ms)=>{t+=ms}}
}

{
  const h=harness()
  h.watchdog.start()
  h.advance(IDLE_MS-1)
  assert.equal(h.watchdog.check(),false)
  assert.deepEqual(h.exits,[])
  h.advance(1)
  assert.equal(h.watchdog.check(),true)
  assert.deepEqual(h.exits,['idle'])
  assert.equal(h.timers[0].unrefed,true)
  assert.equal(h.timers[0].cleared,true)
  assert.equal(h.watchdog.check(),false)
}

{
  const h=harness(HOT)
  h.advance(PRESSURE_IDLE_MS-1)
  assert.equal(h.watchdog.check(),false)
  assert.deepEqual(h.exits,[])
  h.advance(1)
  assert.equal(h.watchdog.check(),true)
  assert.deepEqual(h.exits,['pressure'])
}

{
  const h=harness(STARVED)
  h.advance(PRESSURE_IDLE_MS)
  assert.equal(h.watchdog.check(),true)
  assert.deepEqual(h.exits,['pressure'])
}

{
  // A live request is never cut off, whatever the pressure says.
  const h=harness({psiFullAvg10:50,memAvailableBytes:1})
  h.watchdog.begin()
  h.advance(10*IDLE_MS)
  assert.equal(h.watchdog.check(),false)
  assert.deepEqual(h.exits,[])
  assert.equal(h.watchdog.active,1)
  h.watchdog.end()
  assert.equal(h.watchdog.check(),false)
  h.advance(PRESSURE_IDLE_MS)
  assert.equal(h.watchdog.check(),true)
  assert.deepEqual(h.exits,['pressure'])
}

{
  const h=harness()
  h.advance(IDLE_MS-1)
  h.watchdog.touch()
  h.advance(IDLE_MS-1)
  assert.equal(h.watchdog.check(),false)
  h.advance(1)
  assert.equal(h.watchdog.check(),true)
  assert.deepEqual(h.exits,['idle'])
}

{
  const h=harness()
  h.watchdog.start()
  h.watchdog.start()
  assert.equal(h.timers.length,1)
  h.watchdog.stop()
  h.watchdog.start()
  assert.equal(h.timers.length,1)
  h.advance(10*IDLE_MS)
  assert.equal(h.watchdog.check(),false)
  assert.deepEqual(h.exits,[])
  assert.equal(h.timers[0].cleared,true)
}

{
  // An unreadable /proc must never accelerate the exit.
  let t=0
  const exits=[]
  const watchdog=createIdleWatchdog({
    now:()=>t,
    pressure:()=>{throw new Error('proc gone')},
    onExit:reason=>exits.push(reason),
    setTimer:()=>({unref(){}}),
    clearTimer:()=>{},
  })
  t=IDLE_MS-1
  assert.equal(watchdog.check(),false)
  t=IDLE_MS
  assert.equal(watchdog.check(),true)
  assert.deepEqual(exits,['idle'])
}

// The load guard: no process is started here, the reader is injected.
assert.equal(freeVramMiB({run:()=>'  1234 \n'}),1234)
assert.equal(freeVramMiB({run:()=>'100\n200\n'}),200)
assert.equal(freeVramMiB({run:()=>{throw new Error('no nvidia-smi')}}),null)
const MB=1024*1024
const MODEL=1024*MB
assert.equal(preflight({modelBytes:MODEL,gpu:true,freeVramMiB:2000}).ok,true)
assert.equal(preflight({modelBytes:MODEL,gpu:true,freeVramMiB:1049}).ok,false)
assert.equal(preflight({modelBytes:MODEL,gpu:true,freeVramMiB:1075}).ok,false)
assert.equal(preflight({modelBytes:MODEL,gpu:true,freeVramMiB:1076}).ok,true)
assert.equal(preflight({modelBytes:MODEL,gpu:true,freeVramMiB:null}).ok,true)
assert.equal(preflight({modelBytes:MODEL,gpu:false,memAvailableBytes:2000*MB}).ok,true)
assert.equal(preflight({modelBytes:MODEL,gpu:false,memAvailableBytes:1075*MB}).ok,false)
assert.equal(preflight({modelBytes:MODEL,gpu:false,memAvailableBytes:1076*MB}).ok,true)
assert.equal(preflight({modelBytes:MODEL,gpu:false,memAvailableBytes:null}).ok,true)
assert.equal(preflight({modelBytes:MODEL,gpu:true,freeVramMiB:10,memAvailableBytes:10}).ok,false)
assert.match(preflight({modelBytes:MODEL,gpu:true,freeVramMiB:10}).reason,/free VRAM 10 MiB/)

// Waiting for a window is patience, never competition. Clock, reader and sleep are injected.
assert.equal(VRAM_POLL_MS,2000)
assert.equal(vramNeedBytes(MODEL),Math.ceil(MODEL*1.05))
{
  let t=0
  const slept=[]
  const result=await waitForVram({modelBytes:MODEL,gpu:true,waitMs:10000,pollMs:2000,now:()=>t,
    probe:()=>t<4000?500:2000,sleep:async ms=>{slept.push(ms);t+=ms},log:()=>{}})
  assert.equal(result.ok,true)
  assert.equal(result.free,2000)
  assert.equal(result.waited,4000)
  assert.deepEqual(slept,[2000,2000])
}
{
  let t=0
  const result=await waitForVram({modelBytes:MODEL,gpu:true,waitMs:3000,pollMs:2000,now:()=>t,
    probe:()=>500,sleep:async ms=>{t+=ms},log:()=>{}})
  assert.equal(result.ok,false)
  assert.equal(result.waited,4000)
  assert.match(result.reason,/still below/)
  assert.match(result.reason,/1076 MiB/)
}
{
  const slept=[]
  const result=await waitForVram({modelBytes:MODEL,gpu:true,waitMs:10000,pollMs:2000,now:()=>0,
    probe:()=>5000,sleep:async ms=>{slept.push(ms)},log:()=>{}})
  assert.equal(result.ok,true)
  assert.deepEqual(slept,[])
}
{
  // Off by default, and never probing when the model is not going to the GPU.
  let probes=0
  const probe=()=>{probes++;return 10}
  assert.equal((await waitForVram({modelBytes:MODEL,gpu:true,waitMs:0,probe,now:()=>0,
    sleep:async()=>{},log:()=>{}})).ok,true)
  assert.equal((await waitForVram({modelBytes:MODEL,gpu:false,waitMs:10000,probe,now:()=>0,
    sleep:async()=>{},log:()=>{}})).ok,true)
  assert.equal(probes,0)
}
{
  // An unreadable reading hands the decision back to the guard instead of loading.
  const result=await waitForVram({modelBytes:MODEL,gpu:true,waitMs:5000,pollMs:1000,now:()=>0,
    probe:()=>null,sleep:async()=>{},log:()=>{}})
  assert.equal(result.ok,true)
  assert.equal(result.free,null)
}

{
  let t=0
  const result=await waitForVram({modelBytes:MODEL,gpu:true,waitMs:20000,stableMs:6000,now:()=>t,
    probe:()=>t===4000?0:4000,sleep:async ms=>{t+=ms}})
  assert.equal(result.waited,12000)
  assert.equal(result.ok,true)
}
console.log('idle.test.mjs: all checks passed')
