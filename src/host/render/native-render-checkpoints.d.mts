export interface FrameRange {from:number;to:number}
export interface SourceClosure {files:Array<{path:string;bytes:number;sha256:string}>;digest:string}
export interface CheckpointLease {root:string;close():void}
export const CHECKPOINT_CACHE_LIMIT:number;
export function canonical(value:unknown):string;
export function fileDigest(path:string):string;
export function sourceClosure(root:string):SourceClosure;
export function verifySourceClosure(root:string,closure:SourceClosure):void;
export function segmentRanges(frames:number,segmentFrames:number):FrameRange[];
export function acquireCheckpointLease(root:string,forbidden?:string[]):CheckpointLease;
export function nativeRuntimeIdentity(upstreamRoot:string):unknown;
export class NativeSegmentCache{
 constructor(lease:CheckpointLease,identity:unknown,limit?:number);
 readonly group:string;readonly root:string;readonly key:string;
 read(range:FrameRange):null|{path:string;manifest:{sha256:string;bytes:number;from:number;to:number;key:string}};
 publish(range:FrameRange,path:string):boolean;
 discardCompleted():void;
}
export function renderNativeSegments<T>(options:{cache:NativeSegmentCache;frames:number;segmentFrames:number;work:string;
 renderRange(path:string,range:FrameRange):Promise<void>;verifyRange(path:string,range:FrameRange):Promise<void>;
 verifySource():void;finish(parts:string[]):Promise<T>;
 onProgress?:(event:{event:string;completed_frames:number;total_frames:number;reused:boolean;cache_saved:boolean})=>void;
}):Promise<T>;
