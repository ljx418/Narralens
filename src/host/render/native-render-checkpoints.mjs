/** Completed range cache for the existing native renderer, never a Job authority. */
import {createHash,randomUUID} from 'node:crypto';
import {constants,openSync,closeSync,readSync,lstatSync,fstatSync,realpathSync,readdirSync,readFileSync,readlinkSync,mkdirSync,writeFileSync,linkSync,copyFileSync,chmodSync,rmSync,fsyncSync} from 'node:fs';
import {dirname,basename,join,resolve,isAbsolute,sep} from 'node:path';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
export const CHECKPOINT_CACHE_LIMIT=1536*1024*1024;
export function canonical(value){if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';return JSON.stringify(value);}
export function fileDigest(path){const h=createHash('sha256'),fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW),buffer=Buffer.alloc(1024*1024);try{if(!fstatSync(fd).isFile())throw Error('CHECKPOINT_NOT_FILE');for(let n;(n=readSync(fd,buffer,0,buffer.length,null))>0;)h.update(buffer.subarray(0,n));return h.digest('hex');}finally{closeSync(fd);}}
const digest=value=>createHash('sha256').update(canonical(value)).digest('hex');
const within=(root,path)=>path===root||path.startsWith(root+sep);
function privateDirectory(path,create=false){
 const p=resolve(path);if(create&&!exists(p)){privateDirectory(dirname(p));mkdirSync(p,{mode:0o700});}
 const s=lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid?.()||(s.mode&0o077)!==0||realpathSync(p)!==p)throw Error('CHECKPOINT_DIRECTORY_UNVERIFIED');return p;
}
function readPrivate(path){const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);try{const s=fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid?.()||(s.mode&0o077)!==0||s.size>1048576)throw Error('CHECKPOINT_MANIFEST_UNVERIFIED');return readFileSync(fd,'utf8');}finally{closeSync(fd);}}
function exists(p){try{lstatSync(p);return true;}catch(e){if(e.code==='ENOENT')return false;throw e;}}
export function sourceClosure(root){
 const base=realpathSync(root),files=[];if(base!==resolve(root))throw Error('CHECKPOINT_SOURCE_ALIAS');
 function walk(dir){for(const name of readdirSync(dir).sort()){const p=join(dir,name),s=lstatSync(p);if(s.isSymbolicLink())throw Error('CHECKPOINT_SOURCE_ALIAS');if(s.isDirectory())walk(p);else if(s.isFile())files.push({path:p.slice(base.length+1),bytes:s.size,sha256:fileDigest(p)});else throw Error('CHECKPOINT_SOURCE_SPECIAL_FILE');}}
 walk(base);return {files,digest:digest(files)};
}
export function verifySourceClosure(root,closure){const base=resolve(root),known=new Set(closure.files.map(f=>f.path));
 function additions(dir){for(const name of readdirSync(dir)){const p=join(dir,name),st=lstatSync(p),rel=p.slice(base.length+1);if(st.isSymbolicLink())throw Error('CHECKPOINT_SOURCE_ALIAS');if(st.isDirectory())additions(p);else if(!known.has(rel)&&!rel.startsWith('.film/cache/'))throw Error('CHECKPOINT_SOURCE_CHANGED');}}
 if(realpathSync(root)!==base)throw Error('CHECKPOINT_SOURCE_ALIAS');additions(base);for(const f of closure.files){const p=resolve(root,f.path);if(!within(resolve(root),p)||realpathSync(p)!==p||lstatSync(p).size!==f.bytes||fileDigest(p)!==f.sha256)throw Error('CHECKPOINT_SOURCE_CHANGED');}}
export function segmentRanges(frames,segmentFrames){
 if(!Number.isSafeInteger(frames)||frames<1||!Number.isSafeInteger(segmentFrames)||segmentFrames<1||segmentFrames>1800)throw Error('CHECKPOINT_RANGE_INVALID');
 const out=[];for(let from=0;from<frames;from+=segmentFrames)out.push({from,to:Math.min(frames,from+segmentFrames)});return out;
}
/** Called before media-process policy installation. Kernel flock survives launcher exit. */
export function acquireCheckpointLease(root,forbidden=[]){
 if(!isAbsolute(root))throw Error('CHECKPOINT_ROOT_NOT_ABSOLUTE');const p=resolve(root);
 if(forbidden.some(f=>within(resolve(f),p)||within(p,resolve(f))))throw Error('CHECKPOINT_ROOT_OVERLAP');
 privateDirectory(p,true);const path=join(p,'.lease.lock'),fd=openSync(path,constants.O_CREAT|constants.O_RDWR|constants.O_NOFOLLOW,0o600);
 try{const held=fstatSync(fd),s=lstatSync(path);if(!held.isFile()||s.isSymbolicLink()||held.dev!==s.dev||held.ino!==s.ino||held.uid!==process.getuid?.()||(held.mode&0o077)!==0)throw Error('CHECKPOINT_LOCK_UNVERIFIED');
  const stdio=Array.from({length:10},()=> 'ignore');stdio[9]=fd;
  const lock=spawnSync('flock',['--exclusive','9'],{stdio});if(lock.error||lock.status!==0)throw Error('CHECKPOINT_LOCK_UNAVAILABLE');
  return {root:p,close:()=>closeSync(fd)};
 }catch(e){closeSync(fd);throw e;}
}
/** Only immutable successful segments are indexed. A killed temporary is never read. */
export class NativeSegmentCache{
 constructor(lease,identity,limit=CHECKPOINT_CACHE_LIMIT){this.root=privateDirectory(lease.root);this.key=digest(identity);this.group=join(this.root,this.key);this.identity=identity;this.limit=limit;privateDirectory(this.group,true);this.#writeOnce(join(this.group,'identity.json'),{format:'narralens.native-checkpoint@1',identity});}
 #writeOnce(path,value){const data=canonical(value)+'\n';if(exists(path)){if(lstatSync(path).isSymbolicLink()||readPrivate(path)!==data)throw Error('CHECKPOINT_MANIFEST_CONFLICT');return;}
  const tmp=path+'.'+randomUUID()+'.tmp';try{writeFileSync(tmp,data,{flag:'wx',mode:0o600});const fd=openSync(tmp,constants.O_RDONLY);try{fsyncSync(fd);}finally{closeSync(fd);}try{linkSync(tmp,path);}catch(e){if(e.code!=='EEXIST'||readPrivate(path)!==data)throw e;}const d=openSync(dirname(path),constants.O_RDONLY|constants.O_DIRECTORY);try{fsyncSync(d);}finally{closeSync(d);}}finally{rmSync(tmp,{force:true});}}
 #manifest(range){return join(this.group,range.from+'-'+range.to+'.json');}
 read(range){const p=this.#manifest(range);if(!exists(p))return null;if(lstatSync(p).isSymbolicLink())throw Error('CHECKPOINT_MANIFEST_ALIAS');const m=JSON.parse(readPrivate(p));
  if(m.key!==this.key||m.from!==range.from||m.to!==range.to||!/^[a-f0-9]{64}$/.test(m.sha256)||!Number.isSafeInteger(m.bytes)||m.bytes<=0)throw Error('CHECKPOINT_MANIFEST_INVALID');
  const video=join(this.group,m.sha256+'.mp4');if(!exists(video)||realpathSync(video)!==video||lstatSync(video).size!==m.bytes||fileDigest(video)!==m.sha256)throw Error('CHECKPOINT_DATA_CHANGED');return {path:video,manifest:m};}
 publish(range,path){
  const sha256=fileDigest(path),bytes=lstatSync(path).size;let used=0;
  const scan=dir=>{for(const name of readdirSync(dir)){const p=join(dir,name),s=lstatSync(p);if(s.isSymbolicLink())throw Error('CHECKPOINT_CACHE_ALIAS');if(s.isDirectory())scan(p);else if(s.isFile())used+=s.size;else throw Error('CHECKPOINT_CACHE_SPECIAL_FILE');}};scan(this.root);
  const blob=join(this.group,sha256+'.mp4');if(!exists(blob)&&used+bytes>this.limit)return false;
  // Copy to a private cache-local temporary: EXDEV is ordinary for Windows delivery staging.
  // It also prevents a later write to staging from mutating a sealed cache blob.
  const tmp=join(this.group,sha256+'.'+randomUUID()+'.tmp');
  try{
   copyFileSync(path,tmp,constants.COPYFILE_EXCL);chmodSync(tmp,0o600);
   if(lstatSync(tmp).size!==bytes||fileDigest(tmp)!==sha256)throw Error('CHECKPOINT_COPY_CHANGED');
   const fd=openSync(tmp,constants.O_RDONLY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}
   try{linkSync(tmp,blob);}catch(e){if(e.code!=='EEXIST')throw e;if(lstatSync(blob).size!==bytes||fileDigest(blob)!==sha256)throw Error('CHECKPOINT_DATA_CONFLICT');}
  }finally{rmSync(tmp,{force:true});}
  this.#writeOnce(this.#manifest(range),{key:this.key,...range,bytes,sha256});return true;
 }
 discardCompleted(){privateDirectory(this.group);rmSync(this.group,{recursive:true});}
}
/** Scheduling only: callbacks remain the pinned upstream renderer, decoder and mux. */
export async function renderNativeSegments({cache,frames,segmentFrames,work,renderRange,verifyRange,verifySource,finish,onProgress=()=>{}}){
 if(!isAbsolute(work))throw Error('CHECKPOINT_WORK_NOT_ABSOLUTE');const parent=resolve(dirname(work));if(realpathSync(parent)!==parent||!lstatSync(parent).isDirectory()||lstatSync(parent).uid!==process.getuid?.())throw Error('CHECKPOINT_WORK_PARENT_UNVERIFIED');
 mkdirSync(work,{mode:0o700});if(realpathSync(work)!==resolve(work)||!lstatSync(work).isDirectory())throw Error('CHECKPOINT_WORK_ALIAS');
 const parts=[];let completed=0;
 for(const range of segmentRanges(frames,segmentFrames)){
  verifySource();const hit=cache.read(range);let path,saved=!!hit;
  if(hit){await verifyRange(hit.path,range);path=hit.path;}
  else{path=join(work,range.from+'-'+range.to+'.mp4');await renderRange(path,range);await verifyRange(path,range);verifySource();saved=cache.publish(range,path);}
  parts.push(path);completed=range.to;onProgress({event:'native_checkpoint_complete',completed_frames:completed,total_frames:frames,reused:!!hit,cache_saved:saved});
 }
 verifySource();const result=await finish(parts);verifySource();cache.discardCompleted();return result;
}

/** Runtime bytes which can change native pictures/encoding, without starting a browser. */
export function nativeRuntimeIdentity(upstreamRoot){
 const require=createRequire(resolve(upstreamRoot,'packages/openfilm/src/host.mjs'));
 const pkg=dirname(require.resolve('playwright-core')),browserMeta=JSON.parse(readFileSync(join(pkg,'browsers.json'),'utf8'));
 const browser=realpathSync(require('playwright-core').chromium.executablePath());
 let install=dirname(browser);while(!/^chromium-\d+$/.test(basename(install))){const parent=dirname(install);if(parent===install)throw Error('CHECKPOINT_BROWSER_LAYOUT_UNSUPPORTED');install=parent;}
 const cacheRoot=dirname(install),entry=browserMeta.browsers.find(b=>b.name==='chromium-headless-shell');if(!entry)throw Error('CHECKPOINT_BROWSER_METADATA_UNAVAILABLE');
 const revisions=new Set([String(entry.revision),...Object.values(entry.revisionOverrides??{}).map(String)]);
 const headless=readdirSync(cacheRoot).filter(name=>/^chromium_headless_shell-\d+$/.test(name)&&revisions.has(name.slice('chromium_headless_shell-'.length)));
 if(!headless.length)throw Error('CHECKPOINT_HEADLESS_BROWSER_UNAVAILABLE');
 const browserFiles=[];
 function browserTree(dir,base){for(const name of readdirSync(dir).sort()){const path=join(dir,name),st=lstatSync(path);if(st.isDirectory())browserTree(path,base);else if(st.isFile())browserFiles.push([path.slice(base.length+1),fileDigest(path)]);else if(st.isSymbolicLink()){const real=realpathSync(path);if(real.toLowerCase().startsWith('/mnt/j')||lstatSync(real).isDirectory())throw Error('CHECKPOINT_BROWSER_ALIAS');browserFiles.push([path.slice(base.length+1),fileDigest(real)]);}else throw Error('CHECKPOINT_BROWSER_SPECIAL_FILE');}}
 for(const root of [install,...headless.map(name=>join(cacheRoot,name))])browserTree(root,cacheRoot);
 const browsers={bytes_sha256:digest(browserFiles),metadata_sha256:fileDigest(join(pkg,'browsers.json'))};
 const tools={};for(const name of ['ffmpeg','ffprobe']){const p=(process.env.PATH??'').split(':').map(dir=>join(dir,name)).find(exists);if(!p)throw Error('CHECKPOINT_MEDIA_TOOL_MISSING');tools[name]=fileDigest(realpathSync(p));}
 const fontFiles=[];
 const catalog=spawnSync('fc-list',['--format','%{file}\n'],{encoding:'utf8',timeout:30000,maxBuffer:1048576});
 if(catalog.error||catalog.status!==0||!catalog.stdout.trim())throw Error('CHECKPOINT_FONT_CATALOG_UNAVAILABLE');
 for(const file of [...new Set(catalog.stdout.trim().split('\n'))].sort()){
  if(resolve(file).toLowerCase().startsWith('/mnt/j'))throw Error('CHECKPOINT_FONT_ROOT_UNSUPPORTED');
  const real=realpathSync(file);if(real.toLowerCase().startsWith('/mnt/j'))throw Error('CHECKPOINT_FONT_ROOT_UNSUPPORTED');fontFiles.push([file,fileDigest(real)]);
 }
 function config(path){if(!exists(path))return;const st=lstatSync(path);
  if(st.isSymbolicLink()){const real=realpathSync(path);if(real.toLowerCase().startsWith('/mnt/j')||lstatSync(real).isDirectory())throw Error('CHECKPOINT_FONT_CONFIG_ALIAS');fontFiles.push([path,fileDigest(real)]);}
  else if(st.isDirectory())for(const name of readdirSync(path).sort())config(join(path,name));else if(st.isFile())fontFiles.push([path,fileDigest(path)]);
 }
 for(const file of ['/etc/fonts',join(process.env.HOME??'/nonexistent','.fonts.conf'),join(process.env.HOME??'/nonexistent','.fonts.conf.d'),join(process.env.HOME??'/nonexistent','.config/fontconfig')])config(file);
 return {node:process.versions.node,platform:process.platform,arch:process.arch,boot_id:readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim(),packages_sha256:exists('/var/lib/dpkg/status')?fileDigest('/var/lib/dpkg/status'):null,browsers,tools,font_sha256:digest(fontFiles),lang:process.env.LANG??'',lc_all:process.env.LC_ALL??''};
}
