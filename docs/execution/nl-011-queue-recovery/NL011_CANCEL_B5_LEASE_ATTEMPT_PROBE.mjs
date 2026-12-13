// NL-011 B5 · the lease attempt ruling in the cancellation control.
//
// One operation, one identity: the project, the Job and the complete Workflow
// ExecutionBinding the operation was made against. The lease counter of that Job is
// NOT part of the identity — the Host counts the leases it takes for a Job, and a new
// lease of the same Job is still the same cancellation of the same Job, with the same
// request identity. A fact of the same project, the same Job and the same complete
// binding whose lease attempt moved forward updates the observation record and the
// known terminal state; the operation keeps its identity and its key.
//
// Six observations are made here, each in its own rendering:
//
//   1. the lease moved and settled: the terminal state of that lease stays known when
//      the outer projection disappears;
//   2. a receipt of an OLDER lease of the same Job does not speak for the operation;
//   3. a receipt of ANOTHER execution binding of the same Job does not speak for it;
//   4. a NEW lease of the same Job does not inherit the terminal state of the old one;
//   5. an answer that confirms ANOTHER execution binding is not this operation's answer;
//   6. the outer observation of ANOTHER execution binding does not join the operation.
//
// The probe prints what it observed and compares it with the ruling. It exits 0 when
// every rule holds and 1 when one of them does not — so the same file can be run
// before and after a change.
//
// 运行目录：仓库根。
// NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_CANCEL_B5_LEASE_ATTEMPT_PROBE.mjs
import { Window } from 'happy-dom';
import { readFileSync } from 'node:fs';
const window = new Window({ url: 'http://local.test' });
globalThis.window=window;globalThis.document=window.document;globalThis.HTMLElement=window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const { createElement:h }=await import('react');
const { act,cleanup,render,fireEvent,screen}=await import('@testing-library/react');
const { JobCancelControl }=await import('../../../src/app/observation/JobCancelControl.tsx');
const vector=JSON.parse(readFileSync('docs/agent-driven-v1/cp-a0/contract-vectors.json','utf8'))
  .vectors.find(v=>v.id==='definition:JobReceipt:valid').value;
const binding=(over={})=>({...vector.execution,run_id:'run-a',...over});
const job=(over={})=>({...vector,job_id:'job-a',project_id:'project-a',state:'running',attempt:1,execution:binding(),...over});
const answerText=()=>document.querySelector('[data-nl-job-answer="state"]')?.textContent??null;
const factText=()=>document.querySelector('[data-nl-job-fact="state"]')?.textContent??null;
const view=(jobs,p)=>h(JobCancelControl,{projectId:'project-a',runId:'run-a',jobs,cancel:p,readBackAttempts:1,readBackTimeoutMs:50,readBackDelayMs:0});
const settle=()=>act(async()=>{await new Promise((resolve)=>setTimeout(resolve,60));});
/** The first reconciliation entry of the rendering, if one is offered at all. */
const reconcileButton=()=>screen.queryAllByRole('button',{name:/对账该作业状态/})[0]??null;
/** Reconcile by hand, if the entry is offered. */
const reconcile=async()=>{
  const button=reconcileButton();
  if(button===null)return false;
  fireEvent.click(button);
  await settle();
  return true;
};
const facts={};

// 1 · the lease moved and settled, and the outer projection disappears.
{
  const p={
    cancel:async()=>job({state:'cancel_requested',attempt:0}),
    read:async()=>job({state:'cancel_requested',attempt:0}),
  };
  const v=render(view([job({state:'queued',attempt:0})],p));
  fireEvent.click(screen.getByRole('button',{name:'取消当前作业'}));
  await settle();
  facts.s7_answerBeforeTheLeaseMoved=answerText();
  // The lease was taken again: the outer projection carries the new lease.
  v.rerender(view([job({state:'running',attempt:1})],p));
  await settle();
  facts.s7_answerAfterTheLeaseMoved=answerText();
  facts.s7_factAfterTheLeaseMoved=factText();
  // The new lease settled: the outer projection carries its terminal state.
  v.rerender(view([job({state:'completed_after_cancel',attempt:1})],p));
  await settle();
  facts.s7_answerWhenTheLeaseSettled=answerText();
  // The outer projection is unavailable for a moment.
  v.rerender(view(null,p));
  await settle();
  facts.s7_answerWhenTheProjectionIsUnavailable=answerText();
  cleanup();
}

// 2 · an older lease of the same Job does not speak for the operation.
{
  let reads=0;
  const p={
    cancel:async()=>job({state:'cancel_requested',attempt:1}),
    read:async()=>{
      reads+=1;
      // The read-back answers the lease that moved forward; the reconciliation that
      // follows answers the lease before it.
      return reads===1
        ?job({state:'cancel_requested',attempt:2})
        :job({state:'cancelled',attempt:1});
    },
  };
  render(view([job()],p));
  fireEvent.click(screen.getByRole('button',{name:'取消当前作业'}));
  await settle();
  facts.olderLease_answerAfterTheLeaseMoved=answerText();
  facts.olderLease_factAfterTheLeaseMoved=factText();
  facts.olderLease_reconciliationOffered=await reconcile();
  facts.olderLease_answerAfterTheOlderReceipt=answerText();
  cleanup();
}

// 3 · another execution binding of the same Job does not speak for the operation.
{
  const p={
    cancel:async()=>job({state:'cancel_requested',attempt:1}),
    // Another workflow attempt of the same Job is another reservation.
    read:async()=>job({state:'cancelled',execution:binding({attempt:2})}),
  };
  render(view([job()],p));
  fireEvent.click(screen.getByRole('button',{name:'取消当前作业'}));
  await settle();
  facts.otherBinding_answerBeforeTheReconciliation=answerText();
  facts.otherBinding_reconciliationOffered=await reconcile();
  facts.otherBinding_answerAfterTheReconciliation=answerText();
  cleanup();
}

// 4 · a new lease of the same Job does not inherit the terminal state of the old one.
{
  const p={
    cancel:async()=>job({state:'cancel_requested',attempt:1}),
    read:async()=>job({state:'cancelled',attempt:1}),
  };
  const v=render(view([job()],p));
  fireEvent.click(screen.getByRole('button',{name:'取消当前作业'}));
  await settle();
  facts.newLease_answerBeforeTheNewLease=answerText();
  // The lease was taken again: the outer projection carries the new lease.
  v.rerender(view([job({state:'running',attempt:2})],p));
  await settle();
  facts.newLease_answerAfterTheNewLease=answerText();
  // The new lease is not settled: the operator may reconcile it again.
  facts.newLease_reconciliationOffered=reconcileButton()!==null;
  cleanup();
}

// 5 \u00b7 the Host's own answer carries another execution binding.
{
  const foreign=()=>binding({attempt:2});
  const p={
    cancel:async()=>job({state:'cancelled',attempt:1,execution:foreign()}),
    read:async()=>job({state:'cancelled',attempt:1,execution:foreign()}),
  };
  render(view([job()],p));
  fireEvent.click(screen.getByRole('button',{name:'\u53d6\u6d88\u5f53\u524d\u4f5c\u4e1a'}));
  await settle();
  facts.foreignCancelAnswer_answer=answerText();
  facts.foreignCancelAnswer_fact=factText();
  facts.foreignCancelAnswer_reconciliationOffered=reconcileButton()!==null;
  cleanup();
}

// 6 \u00b7 the outer observation carries another execution binding of the same Job.
{
  const p={
    cancel:async()=>job({state:'cancel_requested',attempt:1}),
    read:async()=>job({state:'cancel_requested',attempt:1}),
  };
  const v=render(view([job()],p));
  fireEvent.click(screen.getByRole('button',{name:'\u53d6\u6d88\u5f53\u524d\u4f5c\u4e1a'}));
  await settle();
  v.rerender(view([job({state:'cancelled',attempt:1,execution:binding({attempt:2})})],p));
  await settle();
  facts.foreignProjection_answer=answerText();
  facts.foreignProjection_fact=factText();
  cleanup();
}

const expected={
  // The record follows the latest trustworthy lease of the same operation.
  s7_answerAfterTheLeaseMoved:'Host 对取消请求的答复：执行中',
  // The terminal state of that lease stays known when the projection disappears.
  s7_answerWhenTheLeaseSettled:'Host 对取消请求的答复：取消后结果仍已到达，按原对账语义保留',
  s7_answerWhenTheProjectionIsUnavailable:'Host 对取消请求的答复：取消后结果仍已到达，按原对账语义保留',
  // An older lease of the same Job does not speak for the operation.
  olderLease_answerAfterTheOlderReceipt:'Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达',
  olderLease_reconciliationOffered:true,
  // Another execution binding of the same Job does not speak for the operation.
  otherBinding_answerAfterTheReconciliation:'Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达',
  otherBinding_reconciliationOffered:true,
  // An answer that confirms another binding is not this operation's answer.
  foreignCancelAnswer_answer:null,
  foreignCancelAnswer_fact:'\u4f5c\u4e1a job-a \u00b7 \u7b2c 1 \u6b21\u5c1d\u8bd5 \u00b7 \u6267\u884c\u4e2d',
  foreignCancelAnswer_reconciliationOffered:true,
  // The settled state of another binding does not join this operation either.
  foreignProjection_answer:'Host \u5bf9\u53d6\u6d88\u8bf7\u6c42\u7684\u7b54\u590d\uff1a\u53d6\u6d88\u5df2\u8bb0\u5f55\uff0c\u5c1a\u672a\u7ed3\u7b97\uff1b\u7ed3\u679c\u4ecd\u53ef\u80fd\u5230\u8fbe',
  foreignProjection_fact:'\u4f5c\u4e1a job-a \u00b7 \u7b2c 1 \u6b21\u5c1d\u8bd5 \u00b7 \u53d6\u6d88\u5df2\u8bb0\u5f55\uff0c\u5c1a\u672a\u7ed3\u7b97\uff1b\u7ed3\u679c\u4ecd\u53ef\u80fd\u5230\u8fbe',
  // A new lease does not inherit the terminal state of the lease before it.
  newLease_answerAfterTheNewLease:'Host 对取消请求的答复：执行中',
  newLease_reconciliationOffered:true,
};
const broken=Object.entries(expected)
  .filter(([fact,value])=>facts[fact]!==value)
  .map(([fact,value])=>({fact,expected:value,observed:facts[fact]??null}));

console.log(JSON.stringify({facts,broken,rulesHeld:broken.length===0},null,2));
await window.happyDOM.close();
process.exitCode=broken.length===0?0:1;
