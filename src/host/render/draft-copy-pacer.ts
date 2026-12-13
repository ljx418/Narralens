import {setTimeout as wait} from 'node:timers/promises';

/** Host-owned IO pacing, never a caller/Storyboard option. No idle burst credit.
 * 4 MiB/s keeps sequential source staging below the existing 256 MiB/min guard.
 * Hash checks, private file descriptors and total cache limits remain unchanged. */
export class DraftCopyPacer {
  constructor(
    private readonly now:()=>number=()=>performance.now(),
    private readonly sleep:(ms:number,signal?:AbortSignal)=>Promise<unknown>=(ms,signal)=>wait(ms,undefined,{signal}),
  ){}
  async beforeWrite(bytes:number,signal?:AbortSignal):Promise<void>{
    signal?.throwIfAborted();
    if(!Number.isSafeInteger(bytes)||bytes<0)throw new RangeError('Invalid copy chunk size');
    if(bytes===0)return;
    const deadline=this.now()+bytes*1000/(4*1024*1024);
    while(this.now()<deadline){await this.sleep(deadline-this.now(),signal);signal?.throwIfAborted();}
  }
}
