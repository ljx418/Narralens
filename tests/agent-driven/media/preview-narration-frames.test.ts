import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {mkdtemp,readFile,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {probeAudio} from '../../../src/host/render/preview-prepared-source.js';
import {ceilAudioFrames} from '../../../src/host/media/audio-frame-rounding.js';
import {ProductError} from '../../../src/host/creative/trusted-context.js';

/**
 * The frame count the preview measures for a registered narration.
 *
 * A narration is registered and planned with its last partial frame kept: the length is
 * rounded UP to whole frames, the WAV is never trimmed and no silence is added to the
 * data. The preview re-measures the very same file from the samples the decoder really
 * produced and has to reach the same number.
 *
 * Every fixture is a synthetic silent WAV in a temp directory: no real sample, no render,
 * no browser, no service.
 */

const FPS={num:30,den:1};
const RATE=24000;

/** One mono 16-bit PCM WAV holding exactly `samples` sample frames. */
function wav(samples:number,sampleRate:number,channels=1):Buffer{
 const data=samples*channels*2;
 const header=Buffer.alloc(44);
 header.write('RIFF',0,'ascii');header.writeUInt32LE(36+data,4);header.write('WAVE',8,'ascii');
 header.write('fmt ',12,'ascii');header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);
 header.writeUInt16LE(channels,22);header.writeUInt32LE(sampleRate,24);
 header.writeUInt32LE(sampleRate*channels*2,28);header.writeUInt16LE(channels*2,32);header.writeUInt16LE(16,34);
 header.write('data',36,'ascii');header.writeUInt32LE(data,40);
 return Buffer.concat([header,Buffer.alloc(data)]);
}

let root='';
const written=new Map<string,Buffer>();
beforeAll(async()=>{root=await mkdtemp(join(tmpdir(),'narralens-preview-frames-'));
 for(const [name,samples] of [['partial-tail.wav',1895520],['whole-frames.wav',96000],['one-frame-short.wav',1894400]] as const){
  const bytes=wav(samples,RATE);
  await writeFile(join(root,name),bytes);
  written.set(name,bytes);
 }});
afterAll(async()=>{await rm(root,{recursive:true,force:true});});

let decoded=0;
const nextDecoded=()=>join(root,`decoded-${++decoded}.pcm`);

async function measure(name:string,expectedFrames:number){
 return probeAudio(join(root,name),expectedFrames,FPS,nextDecoded());
}

describe('the preview narration frame count',()=>{
 it('keeps the last partial frame of a real registered narration',async()=>{
  // 1895520 decoded sample frames at 24000 Hz and 30 fps is 2369.4 frames: the planned
  // length is 2370, because the tail is kept and never rounded away.
  const facts=await measure('partial-tail.wav',2370);
  expect(facts.sample_rate).toBe(RATE);
  expect(facts.sample_count).toBe(1895520);
  expect(facts.channels).toBe(1);
 },30000);

 it('still refuses a narration that really does not cover the planned draft',async()=>{
  // The rounded-down value is not a plan the preview may accept, and one frame more than
  // the file holds is not covered either.
  for(const planned of [2369,2371,1]){
   await expect(measure('partial-tail.wav',planned)).rejects.toMatchObject({
    name:'ProductError',code:'REVISION_CONFLICT',message:'The narration does not cover the planned draft',
   });
  }
 },60000);

 it('measures a narration that ends exactly on a frame boundary',async()=>{
  // 96000 samples at 24000 Hz is exactly 120 frames: nothing is added and nothing removed.
  const facts=await measure('whole-frames.wav',120);
  expect(facts.sample_count).toBe(96000);
  await expect(measure('whole-frames.wav',121)).rejects.toBeInstanceOf(ProductError);
  await expect(measure('whole-frames.wav',119)).rejects.toBeInstanceOf(ProductError);
 },60000);

 it('refuses a narration that is short by a whole frame',async()=>{
  // 1894400 samples is exactly 2368 frames; the plan asks for 2370.
  await expect(measure('one-frame-short.wav',2370)).rejects.toMatchObject({
   code:'REVISION_CONFLICT',message:'The narration does not cover the planned draft',
  });
 },30000);

 it('neither trims nor pads: the file is untouched and the decoded count is the real one',async()=>{
  const before=written.get('partial-tail.wav')!;
  const facts=await measure('partial-tail.wav',2370);
  const after=await readFile(join(root,'partial-tail.wav'));
  expect(after.equals(before)).toBe(true);
  expect(facts.sample_count*2).toBe(before.length-44);
  const decodedInfo=await stat(join(root,`decoded-${decoded}.pcm`));
  expect(decodedInfo.size).toBe(1895520*2);
 },30000);
});

describe('the shared exact frame rounding',()=>{
 it('rounds a partial frame up, exactly',()=>{
  expect(ceilAudioFrames(1895520,24000,FPS)).toBe(2370);
  expect(ceilAudioFrames(1894400,24000,FPS)).toBe(2368);
  expect(ceilAudioFrames(96000,24000,FPS)).toBe(120);
  // A single sample is still one frame: the tail is kept.
  expect(ceilAudioFrames(1,48000,FPS)).toBe(1);
  // A length beyond the safe integer range is not stated at all.
  expect(ceilAudioFrames(2**53-1,1,FPS)).toBe(null);
  expect(ceilAudioFrames(2**53-1,1,{num:1,den:1})).toBe(2**53-1);
 });

 it('states no frame count for an input that is not a positive whole number',()=>{
  for(const bad of [0,-1,1.5,Number.NaN,Number.POSITIVE_INFINITY,2**53]){
   expect(ceilAudioFrames(bad,24000,FPS)).toBe(null);
   expect(ceilAudioFrames(96000,bad,FPS)).toBe(null);
   expect(ceilAudioFrames(96000,24000,{num:bad,den:1})).toBe(null);
   expect(ceilAudioFrames(96000,24000,{num:30,den:bad})).toBe(null);
  }
  expect(ceilAudioFrames(96000,24000,{num:1,den:0})).toBe(null);
  expect(ceilAudioFrames(96000,24000,null as unknown as {num:number;den:number})).toBe(null);
 });

 it('keeps the planned rate rational, including a non-integer frame rate',()=>{
  // 8008 samples at 24000 Hz is exactly ten frames at 30000/1001 fps, and one sample more
  // belongs to the eleventh frame: the boundary is the rational one, not a float's.
  expect(ceilAudioFrames(8008,24000,{num:30000,den:1001})).toBe(10);
  expect(ceilAudioFrames(8009,24000,{num:30000,den:1001})).toBe(11);
 });
});
