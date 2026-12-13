import {describe,it,expect} from 'vitest';
import {DraftCopyPacer} from '../../../src/host/render/draft-copy-pacer.js';

describe('source staging stays inside the existing growth budget',()=>{
  it('paces a full-film source without carrying idle time as burst credit',async()=>{
    let now=0;let waited=0;
    const pacer=new DraftCopyPacer(()=>now,async(ms)=>{now+=ms;waited+=ms;});
    for(let n=0;n<456;n++)await pacer.beforeWrite(1024*1024);
    expect(waited).toBe(114000);
    now+=60000;
    await pacer.beforeWrite(1024*1024);
    expect(waited).toBe(114250);
    expect(60*4).toBeLessThan(256);
  });
  it('waits again after an early timer wakeup',async()=>{
    let now=0;let calls=0;
    const pacer=new DraftCopyPacer(()=>now,async(ms)=>{calls++;now+=calls===1?ms/2:ms;});
    await pacer.beforeWrite(1024*1024);
    expect(now).toBe(250);expect(calls).toBe(2);
  });
  it('cancels while awaiting a paced write',async()=>{
    const controller=new AbortController();const reason=new Error('stop');
    const pacer=new DraftCopyPacer(()=>0,async()=>{controller.abort(reason);});
    await expect(pacer.beforeWrite(1024,controller.signal)).rejects.toBe(reason);
  });
});
