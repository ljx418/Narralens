import {it,expect} from 'vitest';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdtemp,rm,readdir,writeFile,readFile,chmod,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {writePrivateJson} from '../../../src/host/agent-driven/owned-runtime.js';
import {
  readNarrationStartupConfiguration,NarrationConfigurationError,
  NARRATION_REQUIRED_ENVIRONMENT,NARRATION_OPTIONAL_ENVIRONMENT,NARRATION_SOURCE_ROOT_ENVIRONMENT,
  NARRATION_CONFIGURATION_NAMES,NARRATION_CONFIGURATION_FILE_ENVIRONMENT,NARRATION_STARTUP_FINGERPRINT_FORMAT,
  narrationStartupFingerprint,parseOperatorConfigurationFile,
} from '../../../src/host/agent-driven/narration-startup-configuration.js';

/**
 * The narration start-up gate of the owned runtime entry.
 *
 * The parser is exercised directly, and the real child entry is spawned three times to
 * prove what an operator sees. Every spawn is refused before the runtime is opened — no
 * listener, no database, no instance file — so no shared service is started or stopped.
 */

const RUNTIME_ROOT='/runtime/root';
const VALID={
  NARRALENS_NARRATION_BASE_URL:'http://127.0.0.1:8090',
  NARRALENS_NARRATION_VOICE_ID:'fixture_voice',
  NARRALENS_NARRATION_AUTHORIZATION_PURPOSE:'narralens-local-narration',
  NARRALENS_NARRATION_MODEL_REVISION:'29e01c4e8d000f4bcd70751be16fa94bf3d85a18',
  [NARRATION_SOURCE_ROOT_ENVIRONMENT]:'/runtime/input',
};

function refusal(env:Record<string,string|undefined>):NarrationConfigurationError{
  try{readNarrationStartupConfiguration(env,RUNTIME_ROOT);}
  catch(error){expect(error).toBeInstanceOf(NarrationConfigurationError);return error as NarrationConfigurationError;}
  throw new Error('The configuration was accepted');
}

it('keeps the previous behaviour when no narration variable is declared',()=>{
  expect(readNarrationStartupConfiguration({},RUNTIME_ROOT)).toBeUndefined();
  expect(readNarrationStartupConfiguration({NARRALENS_LOCAL_ASSETS_ROOT:'/runtime/input'},RUNTIME_ROOT)).toBeUndefined();
  expect(readNarrationStartupConfiguration({NARRALENS_DELIVERY_ROOT:'/runtime/delivery'},RUNTIME_ROOT)).toBeUndefined();
});

it('names exactly what a partial declaration is missing, and never a declared value',()=>{
  const partial=refusal({NARRALENS_NARRATION_BASE_URL:'http://127.0.0.1:8090'});
  expect(partial.message).toBe('INVALID_NARRATION_CONFIGURATION');
  expect(partial.detail).toBe('missing=NARRALENS_NARRATION_VOICE_ID,NARRALENS_NARRATION_AUTHORIZATION_PURPOSE,NARRALENS_NARRATION_MODEL_REVISION');
  // An optional knob alone is still a declaration: it cannot silently stay disabled.
  expect(refusal({NARRALENS_NARRATION_WAIT_MS:'2000'}).detail).toBe('missing='+NARRATION_REQUIRED_ENVIRONMENT.join(','));
  // The candidate has nowhere to land without the configured source root.
  const noRoot=refusal({...VALID,[NARRATION_SOURCE_ROOT_ENVIRONMENT]:undefined});
  expect(noRoot.detail).toBe('missing='+NARRATION_SOURCE_ROOT_ENVIRONMENT);
  // No declared value appears in the refusal.
  for(const error of [partial,noRoot]){
   expect(JSON.stringify({message:error.message,detail:error.detail})).not.toContain('127.0.0.1');
   expect(JSON.stringify({message:error.message,detail:error.detail})).not.toContain('fixture_voice');
  }
});

it('refuses any service address that is not a literal loopback http origin',()=>{
  for(const value of ['https://127.0.0.1:8090','http://10.0.0.5:8090','http://example.test:8090','http://127.0.0.1:8090/api',
    'http://127.0.0.1:8090/?x=1','http://user:secret@127.0.0.1:8090','http://127.0.0.1:8090#f','not a url',
    // A name is refused even though it normally resolves to loopback: the allow-list
    // cannot prove where a name resolves, so the socket is not proven to be local.
    'http://localhost:8090','http://LOCALHOST:8090','http://localhost.:8090','http://[::ffff:127.0.0.1]:8090']){
   const error=refusal({...VALID,NARRALENS_NARRATION_BASE_URL:value});
   expect(error.detail.startsWith('invalid=NARRALENS_NARRATION_BASE_URL(')).toBe(true);
   // The address itself is never echoed back.
   expect(error.detail).not.toContain(value);
  }
});

it('accepts the two literal loopback addresses and nothing else',()=>{
  for(const value of ['http://127.0.0.1:8090','http://[::1]:8090','http://127.0.0.1']){
   expect(readNarrationStartupConfiguration({...VALID,NARRALENS_NARRATION_BASE_URL:value},RUNTIME_ROOT)!.baseUrl).toBe(value);
  }
});

it('refuses an unusable voice, purpose, model revision and bounded wait',()=>{
  expect(refusal({...VALID,NARRALENS_NARRATION_VOICE_ID:'has space'}).detail).toBe('invalid=NARRALENS_NARRATION_VOICE_ID(unusable_shape)');
  expect(refusal({...VALID,NARRALENS_NARRATION_VOICE_ID:''}).detail).toBe('invalid=NARRALENS_NARRATION_VOICE_ID(empty)');
  expect(refusal({...VALID,NARRALENS_NARRATION_AUTHORIZATION_PURPOSE:'a'.repeat(129)}).detail).toBe('invalid=NARRALENS_NARRATION_AUTHORIZATION_PURPOSE(unusable_shape)');
  expect(refusal({...VALID,NARRALENS_NARRATION_MODEL_REVISION:'rev/1'}).detail).toBe('invalid=NARRALENS_NARRATION_MODEL_REVISION(unusable_shape)');
  for(const value of ['0','60001','-1','1.5','2000ms','']){
   const error=refusal({...VALID,NARRALENS_NARRATION_WAIT_MS:value});
   expect(error.detail.startsWith('invalid=NARRALENS_NARRATION_WAIT_MS(')).toBe(true);
  }
  for(const value of ['10001','x']){
   expect(refusal({...VALID,NARRALENS_NARRATION_POLL_MS:value}).detail.startsWith('invalid=NARRALENS_NARRATION_POLL_MS(')).toBe(true);
  }
});

it('refuses a declared but empty source root instead of quietly turning narration off',()=>{
  for(const value of ['','   ']){
   expect(refusal({...VALID,[NARRATION_SOURCE_ROOT_ENVIRONMENT]:value}).detail)
    .toBe(`invalid=${NARRATION_SOURCE_ROOT_ENVIRONMENT}(empty)`);
  }
  expect(refusal({...VALID,[NARRATION_SOURCE_ROOT_ENVIRONMENT]:'/runtime/in\u0000put'}).detail)
   .toBe(`invalid=${NARRATION_SOURCE_ROOT_ENVIRONMENT}(unusable_shape)`);
  // A declared root is returned trimmed, so the assembly never tests it for truthiness.
  expect(readNarrationStartupConfiguration({...VALID,[NARRATION_SOURCE_ROOT_ENVIRONMENT]:' /runtime/input '},RUNTIME_ROOT)!.sourceRoot)
   .toBe('/runtime/input');
});

it('accepts a complete declaration and keeps the private attempts inside the runtime root',()=>{
  const accepted=readNarrationStartupConfiguration(VALID,RUNTIME_ROOT)!;
  expect(accepted).toEqual({
   baseUrl:'http://127.0.0.1:8090',voiceId:'fixture_voice',authorizationPurpose:'narralens-local-narration',
   modelRevision:'29e01c4e8d000f4bcd70751be16fa94bf3d85a18',attemptRoot:join(RUNTIME_ROOT,'narration-attempts'),
   sourceRoot:'/runtime/input',
  });
  expect(accepted.attemptRoot.startsWith(RUNTIME_ROOT+'/')).toBe(true);
  const bounded=readNarrationStartupConfiguration({...VALID,NARRALENS_NARRATION_WAIT_MS:'5000',NARRALENS_NARRATION_POLL_MS:'0'},RUNTIME_ROOT)!;
  expect(bounded.waitBudgetMs).toBe(5000);
  expect(bounded.pollIntervalMs).toBe(0);
  // The bounded wait never reaches the transport timeouts of the adapter's reads.
  expect(NARRATION_OPTIONAL_ENVIRONMENT).toEqual(['NARRALENS_NARRATION_WAIT_MS','NARRALENS_NARRATION_POLL_MS']);
});

it('publishes a safe fingerprint that separates declarations without revealing one',()=>{
  // Nothing declared: the runtime starts exactly as it did before.
  expect(narrationStartupFingerprint({},RUNTIME_ROOT)).toEqual({declared:false,fingerprint:null});
  expect(narrationStartupFingerprint({NARRALENS_LOCAL_ASSETS_ROOT:'/runtime/input'},RUNTIME_ROOT)).toEqual({declared:false,fingerprint:null});
  const current=narrationStartupFingerprint(VALID,RUNTIME_ROOT);
  expect(current.declared).toBe(true);
  expect(current.fingerprint).toMatch(/^[a-f0-9]{64}$/);
  // Same declaration, same digest; any changed part is a different digest.
  expect(narrationStartupFingerprint({...VALID},RUNTIME_ROOT)).toEqual(current);
  for(const changed of [
   {...VALID,NARRALENS_NARRATION_VOICE_ID:'other_voice'},
   {...VALID,NARRALENS_NARRATION_MODEL_REVISION:'other-revision'},
   {...VALID,NARRALENS_NARRATION_AUTHORIZATION_PURPOSE:'another-purpose'},
   {...VALID,NARRALENS_NARRATION_BASE_URL:'http://127.0.0.1:8091'},
   {...VALID,NARRALENS_NARRATION_WAIT_MS:'2000'},
   {...VALID,NARRALENS_NARRATION_POLL_MS:'500'},
   {...VALID,[NARRATION_SOURCE_ROOT_ENVIRONMENT]:'/runtime/other'},
  ]){
   expect(narrationStartupFingerprint(changed,RUNTIME_ROOT).fingerprint).not.toBe(current.fingerprint);
  }
  // The digest is not a value carrier.
  for(const value of ['fixture_voice','narralens-local-narration','29e01c4e8d000f4bcd70751be16fa94bf3d85a18','/runtime/input','127.0.0.1']){
   expect(current.fingerprint).not.toContain(value);
  }
});

it('reads the operator configuration file as data and never as a shell',()=>{
  const parsed=parseOperatorConfigurationFile([
   '# a comment','',
   'NARRALENS_NARRATION_BASE_URL=http://127.0.0.1:8090',
   'export NARRALENS_NARRATION_VOICE_ID="fixture_voice"',
   'NARRALENS_NARRATION_AUTHORIZATION_PURPOSE=  narralens-local-narration  ',
   'NARRALENS_NARRATION_WAIT_MS=2000',
  ].join('\n'));
  expect(parsed).toEqual({
   NARRALENS_NARRATION_BASE_URL:'http://127.0.0.1:8090',
   NARRALENS_NARRATION_VOICE_ID:'fixture_voice',
   NARRALENS_NARRATION_AUTHORIZATION_PURPOSE:'narralens-local-narration',
   NARRALENS_NARRATION_WAIT_MS:'2000',
  });
  // No expansion, no substitution, no command: the text stays text.
  const literal=parseOperatorConfigurationFile('NARRALENS_NARRATION_VOICE_ID=$(id);`id`;$HOME');
  expect(literal.NARRALENS_NARRATION_VOICE_ID).toBe('$(id);`id`;$HOME');
  // A file that names something this operation does not declare is a refusal.
  const file=NARRATION_CONFIGURATION_FILE_ENVIRONMENT;
  for(const [text,detail] of [
   ['PATH=/usr/bin','line_1_unknown_name'],
   ['NARRALENS_NARRATION_VOICE_ID=a\nNARRALENS_NARRATION_VOICE_ID=b','line_2_duplicate_name'],
   ['NARRALENS_NARRATION_VOICE_ID','line_1_not_an_assignment'],
   ['NARRALENS_NARRATION_VOICE_ID=a\u0007b','line_1_unusable_value'],
  ] as const){
   try{parseOperatorConfigurationFile(text);throw new Error('The file was accepted');}
   catch(error){
    expect(error).toBeInstanceOf(NarrationConfigurationError);
    expect((error as NarrationConfigurationError).detail).toBe(`invalid=${file}(${detail})`);
   }
  }
  expect(NARRATION_CONFIGURATION_NAMES).toEqual([
   ...NARRATION_REQUIRED_ENVIRONMENT,...NARRATION_OPTIONAL_ENVIRONMENT,NARRATION_SOURCE_ROOT_ENVIRONMENT,
  ]);
});

const entry=fileURLToPath(new URL('../../../src/host/agent-driven/start-runtime.ts',import.meta.url));
const loader=createRequire(import.meta.url).resolve('tsx/esm');
const vendor=fileURLToPath(new URL('../../../src',import.meta.url));

/** The real child entry. It is refused before the runtime opens, so nothing is started. */
async function spawnEntry(env:Record<string,string>):Promise<{status:number|null;stderr:string;files:string[]}>{
 const root=await mkdtemp(join(tmpdir(),'narralens-narration-entry-'));
 try{
  const runtime=join(root,'runtime');
  const result=spawnSync(process.execPath,['--import',loader,entry,runtime,vendor,'0'],{
   env:{...process.env,NARRALENS_LOCAL_ASSETS_ROOT:join(root,'input'),...env},encoding:'utf8',timeout:180000,
  });
  return {status:result.status,stderr:result.stderr??'',files:await readdir(runtime).catch(()=>[])};
 }finally{await rm(root,{recursive:true,force:true});}
}

it('refuses a partial narration declaration in the real entry and writes no runtime state',async()=>{
 const {status,stderr,files}=await spawnEntry({NARRALENS_NARRATION_BASE_URL:'http://127.0.0.1:8090'});
 expect(status).toBe(1);
 expect(stderr).toContain('NARRALENS_RUNTIME_START_FAILED:INVALID_NARRATION_CONFIGURATION:missing=NARRALENS_NARRATION_VOICE_ID,NARRALENS_NARRATION_AUTHORIZATION_PURPOSE,NARRALENS_NARRATION_MODEL_REVISION');
 // No instance file, no lock takeover, no listener.
 expect(files).toEqual([]);
},240000);

it('refuses a non-loopback service address in the real entry without echoing it',async()=>{
 const {status,stderr,files}=await spawnEntry({...VALID,NARRALENS_NARRATION_BASE_URL:'http://198.51.100.7:8090'});
 expect(status).toBe(1);
 expect(stderr).toContain('NARRALENS_RUNTIME_START_FAILED:INVALID_NARRATION_CONFIGURATION:invalid=NARRALENS_NARRATION_BASE_URL(not_a_loopback_http_origin)');
 expect(stderr).not.toContain('198.51.100.7');
 expect(files).toEqual([]);
},240000);

it('passes a complete narration declaration through the gate and reports no private value',async()=>{
 const {status,stderr,files}=await spawnEntry(VALID);
 // The entry is refused later, at the inherited runtime lock this spawn does not own;
 // the narration gate itself accepted the declaration.
 expect(status).toBe(1);
 expect(stderr).toContain('NARRALENS_RUNTIME_START_FAILED');
 expect(stderr).not.toContain('INVALID_NARRATION_CONFIGURATION');
 expect(stderr).not.toContain('fixture_voice');
 expect(stderr).not.toContain('narralens-local-narration');
 expect(stderr).not.toContain('29e01c4e8d000f4bcd70751be16fa94bf3d85a18');
 expect(files).toEqual([]);
},240000);

it('refuses a host name and an empty source root in the real entry before the runtime opens',async()=>{
 const named=await spawnEntry({...VALID,NARRALENS_NARRATION_BASE_URL:'http://localhost:8090'});
 expect(named.status).toBe(1);
 expect(named.stderr).toContain('NARRALENS_RUNTIME_START_FAILED:INVALID_NARRATION_CONFIGURATION:invalid=NARRALENS_NARRATION_BASE_URL(not_a_loopback_http_origin)');
 expect(named.stderr).not.toContain('localhost');
 expect(named.files).toEqual([]);
 const empty=await spawnEntry({...VALID,[NARRATION_SOURCE_ROOT_ENVIRONMENT]:''});
 expect(empty.status).toBe(1);
 expect(empty.stderr).toContain('NARRALENS_RUNTIME_START_FAILED:INVALID_NARRATION_CONFIGURATION:invalid=NARRALENS_LOCAL_ASSETS_ROOT(empty)');
 expect(empty.files).toEqual([]);
},240000);

const probe=fileURLToPath(new URL('../../../tools/narration-startup-probe.ts',import.meta.url));
const launcher=fileURLToPath(new URL('../../../tools/launch-personal-v1.sh',import.meta.url));
const repository=fileURLToPath(new URL('../../..',import.meta.url));

interface ProbeResult{status:number|null;stdout:string;stderr:string}

/**
 * The real probe, in a minimal environment: an ambient declaration of the operator
 * who runs the suite must never decide what this probe sees.
 */
function runProbe(args:string[],env:Record<string,string>,cwd:string,absent:string):ProbeResult{
 const result=spawnSync(process.execPath,['--import',loader,probe,...args],{
  cwd,encoding:'utf8',timeout:180000,
  env:{PATH:process.env.PATH??'',HOME:cwd,[NARRATION_CONFIGURATION_FILE_ENVIRONMENT]:absent,...env},
 });
 return {status:result.status,stdout:result.stdout??'',stderr:result.stderr??''};
}

/** A private holding directory: the probe and the launcher may write here and nowhere else. */
async function holding():Promise<string>{
 const root=await mkdtemp(join(tmpdir(),'narralens-narration-holding-'));
 await chmod(root,0o700);
 return root;
}

async function configurationFile(root:string,text:string):Promise<string>{
 const path=join(root,'personal-v1.env');
 await writeFile(path,text);
 await chmod(path,0o600);
 return path;
}

it('hands the declaration to the unit explicitly, from the file and from this launch',async()=>{
 const root=await holding();
 const absent=join(root,'absent.env');
 try{
  const file=await configurationFile(root,[
   'NARRALENS_NARRATION_BASE_URL=http://127.0.0.1:8090',
   'NARRALENS_NARRATION_VOICE_ID=file_voice',
   'NARRALENS_NARRATION_AUTHORIZATION_PURPOSE=narralens-local-narration',
   'NARRALENS_NARRATION_MODEL_REVISION=29e01c4e',
  ].join('\n')+'\n');
  const assets=join(root,'input');
  const plan=runProbe(['plan','--runtime-root',join(root,'runtime'),'--default-assets-root',assets],
   {[NARRATION_CONFIGURATION_FILE_ENVIRONMENT]:file},repository,absent);
  expect(plan.status).toBe(0);
  expect(plan.stderr).toBe('');
  // NUL-delimited argv elements: one per declared variable, plus the source root.
  expect(plan.stdout.split('\0').filter(Boolean)).toEqual([
   '--setenv=NARRALENS_NARRATION_BASE_URL=http://127.0.0.1:8090',
   '--setenv=NARRALENS_NARRATION_VOICE_ID=file_voice',
   '--setenv=NARRALENS_NARRATION_AUTHORIZATION_PURPOSE=narralens-local-narration',
   '--setenv=NARRALENS_NARRATION_MODEL_REVISION=29e01c4e',
   `--setenv=${NARRATION_SOURCE_ROOT_ENVIRONMENT}=${assets}`,
  ]);
  // A declaration made in the environment of this launch overrides the file.
  const overridden=runProbe(['plan','--runtime-root',join(root,'runtime'),'--default-assets-root',assets],
   {[NARRATION_CONFIGURATION_FILE_ENVIRONMENT]:file,NARRALENS_NARRATION_VOICE_ID:'launch_voice'},repository,absent);
  expect(overridden.status).toBe(0);
  expect(overridden.stdout).toContain('--setenv=NARRALENS_NARRATION_VOICE_ID=launch_voice');
  expect(overridden.stdout).not.toContain('file_voice');
  // An operator-declared source root is passed, never replaced by the default.
  const declared=runProbe(['plan','--runtime-root',join(root,'runtime'),'--default-assets-root',assets],
   {[NARRATION_CONFIGURATION_FILE_ENVIRONMENT]:file,[NARRATION_SOURCE_ROOT_ENVIRONMENT]:join(root,'declared')},repository,absent);
  expect(declared.stdout).toContain(`--setenv=${NARRATION_SOURCE_ROOT_ENVIRONMENT}=${join(root,'declared')}`);
  // Nothing declared at all: only the default source root, and the operation stays off.
  const off=runProbe(['plan','--runtime-root',join(root,'runtime'),'--default-assets-root',assets],
   {[NARRATION_CONFIGURATION_FILE_ENVIRONMENT]:join(root,'absent.env')},repository,absent);
  expect(off.status).toBe(0);
  expect(off.stdout.split('\0').filter(Boolean)).toEqual([`--setenv=${NARRATION_SOURCE_ROOT_ENVIRONMENT}=${assets}`]);
 }finally{await rm(root,{recursive:true,force:true});}
},240000);

it('refuses an unusable declaration and writes no declared value',async()=>{
 const root=await holding();
 const absent=join(root,'absent.env');
 try{
  const args=['plan','--runtime-root',join(root,'runtime'),'--default-assets-root',join(root,'input')];
  for(const [env,detail] of [
   [{...VALID,[NARRATION_SOURCE_ROOT_ENVIRONMENT]:''},`invalid=${NARRATION_SOURCE_ROOT_ENVIRONMENT}(empty)`],
   [{...VALID,NARRALENS_NARRATION_BASE_URL:'http://localhost:8090'},'invalid=NARRALENS_NARRATION_BASE_URL(not_a_loopback_http_origin)'],
   [{...VALID,NARRALENS_NARRATION_VOICE_ID:'has space'},'invalid=NARRALENS_NARRATION_VOICE_ID(unusable_shape)'],
   [{NARRALENS_NARRATION_BASE_URL:'http://127.0.0.1:8090'},'missing=NARRALENS_NARRATION_VOICE_ID,NARRALENS_NARRATION_AUTHORIZATION_PURPOSE,NARRALENS_NARRATION_MODEL_REVISION'],
  ] as const){
   const refused=runProbe([...args],env,repository,absent);
   expect(refused.status).toBe(2);
   expect(refused.stderr).toBe('NARRALENS_PERSONAL_NARRATION_CONFIGURATION_REFUSED:INVALID_NARRATION_CONFIGURATION:'+detail+'\n');
   expect(refused.stdout).toBe('');
   for(const value of ['fixture_voice','narralens-local-narration','29e01c4e8d000f4bcd70751be16fa94bf3d85a18','127.0.0.1','localhost']){
    expect(refused.stderr).not.toContain(value);
   }
  }
  // A file that is not a private regular file of this operator is refused by name.
  const shared=await configurationFile(root,Object.entries(VALID).map(([name,value])=>`${name}=${value}`).join('\n')+'\n');
  await chmod(shared,0o644);
  const permissive=runProbe([...args],{[NARRATION_CONFIGURATION_FILE_ENVIRONMENT]:shared},repository,absent);
  expect(permissive.status).toBe(0);
  await chmod(shared,0o666);
  const writable=runProbe([...args],{[NARRATION_CONFIGURATION_FILE_ENVIRONMENT]:shared},repository,absent);
  expect(writable.status).toBe(2);
  expect(writable.stderr).toContain(`invalid=${NARRATION_CONFIGURATION_FILE_ENVIRONMENT}(not_a_private_regular_file)`);
  expect(writable.stderr).not.toContain('fixture_voice');
 }finally{await rm(root,{recursive:true,force:true});}
},240000);

it('compares the declaration with what a running instance published',async()=>{
 const root=await holding();
 const absent=join(root,'absent.env');
 try{
  const runtime=join(root,'runtime');
  await mkdir(runtime,{mode:0o700});
  const status=join(root,'status.json');
  const identity={instance_id:'instance_'+'0123456789abcdef'.repeat(2),generation:3};
  await writeFile(status,JSON.stringify({event:'host.status',instance:identity}));
  const args=['compare','--runtime-root',runtime,'--default-assets-root',join(root,'input'),'--status-json',status];
  // An instance that published nothing cannot prove which declaration it carries.
  expect(runProbe(args,{},repository,absent).stdout.trim()).toBe('unverified');
  // The instance this launch would have provisioned carries no narration at all.
  const off=narrationStartupFingerprint({[NARRATION_SOURCE_ROOT_ENVIRONMENT]:join(root,'input')},runtime);
  await writePrivateJson(runtime,'narration-startup-fingerprint.json',{format:NARRATION_STARTUP_FINGERPRINT_FORMAT,...identity,declared:off.declared,fingerprint:off.fingerprint});
  expect(runProbe(args,{},repository,absent).stdout.trim()).toBe('match');
  // The same instance, after the operator declares narration: nothing is reused.
  const declared=runProbe(args,VALID,repository,absent);
  expect(declared.stdout.trim()).toBe('mismatch');
  expect(declared.stderr).toBe('');
  // A fingerprint of another instance or another generation proves nothing.
  await writePrivateJson(runtime,'narration-startup-fingerprint.json',{format:NARRATION_STARTUP_FINGERPRINT_FORMAT,instance_id:identity.instance_id,generation:4,declared:off.declared,fingerprint:off.fingerprint});
  expect(runProbe(args,{},repository,absent).stdout.trim()).toBe('unverified');
  // The source root is part of the declaration: the same narration with another root
  // is a different configuration.
  const declaredHere={...VALID,[NARRATION_SOURCE_ROOT_ENVIRONMENT]:join(root,'input')};
  const published=narrationStartupFingerprint(declaredHere,runtime);
  await writePrivateJson(runtime,'narration-startup-fingerprint.json',{format:NARRATION_STARTUP_FINGERPRINT_FORMAT,...identity,declared:published.declared,fingerprint:published.fingerprint});
  expect(runProbe(args,declaredHere,repository,absent).stdout.trim()).toBe('match');
  expect(runProbe(args,{...declaredHere,[NARRATION_SOURCE_ROOT_ENVIRONMENT]:join(root,'other')},repository,absent).stdout.trim()).toBe('mismatch');
 }finally{await rm(root,{recursive:true,force:true});}
},240000);

it('refuses a bad declaration in the real launcher before any unit or runtime is touched',async()=>{
 const root=await holding();
 const absent=join(root,'absent.env');
 try{
  const runtime=join(root,'runtime');
  for(const env of [
   {NARRALENS_NARRATION_BASE_URL:'http://localhost:8090'},
   {NARRALENS_NARRATION_BASE_URL:'http://127.0.0.1:8090',NARRALENS_NARRATION_VOICE_ID:'fixture_voice'},
   {NARRALENS_NARRATION_BASE_URL:'http://127.0.0.1:8090',NARRALENS_NARRATION_VOICE_ID:'fixture_voice',
    NARRALENS_NARRATION_AUTHORIZATION_PURPOSE:'narralens-local-narration',NARRALENS_NARRATION_MODEL_REVISION:'29e01c4e',
    NARRALENS_LOCAL_ASSETS_ROOT:''},
  ]){
   const result=spawnSync('bash',[launcher,'start'],{
    cwd:repository,encoding:'utf8',timeout:240000,
    env:{PATH:process.env.PATH??'',HOME:root,...env,NARRALENS_PERSONAL_RUNTIME_ROOT:runtime,NARRALENS_PERSONAL_CONFIGURATION_FILE:absent},
   });
   expect(result.status).toBe(2);
   expect(result.stdout).toBe('');
   expect(result.stderr).toContain('The narration configuration was refused; nothing was started.');
   // No runtime root was created and no unit was started.
   await expect(readdir(runtime)).rejects.toMatchObject({code:'ENOENT'});
  }
 }finally{await rm(root,{recursive:true,force:true});}
},300000);

/**
 * The launcher decision itself, in a temporary tree of stand-ins.
 *
 * The real launcher bytes are copied into a private tree whose `systemctl`,
 * `systemd-run`, `node` and inner launcher are stand-ins, so no user service, no
 * runtime and no shared provider is touched. What is under test is only the launcher's
 * own decision: which ready runtime gets its fingerprint checked.
 */
interface LaunchScenario{
 readonly unitAlreadyActive?:boolean;
 /** `undefined` means a concurrent launch owns the unit: systemd-run fails, is-active succeeds. */
 readonly systemdRunSucceeds?:boolean;
 readonly verdict:'match'|'mismatch'|'unverified';
}

async function launcherTree():Promise<string>{
 const tree=await mkdtemp(join(tmpdir(),'narralens-launcher-tree-'));
 const bin=join(tree,'bin'),state=join(tree,'state');
 for(const directory of [bin,state,join(tree,'tools'),join(tree,'node_modules','tsx'),join(tree,'dist','m5'),
  join(tree,'vendor-stub','packages','openfilm'),join(tree,'var','personal-startup')])await mkdir(directory,{recursive:true});
 await writeFile(join(tree,'node_modules','tsx','package.json'),'{}');
 await writeFile(join(tree,'dist','m5','narralens-panel.js'),'// stand-in\n');
 await writeFile(join(tree,'vendor-stub','packages','openfilm','package.json'),'{}');
 await writeFile(join(tree,'tools','run-resource-bounded.py'),'# stand-in\n');
 await writeFile(join(tree,'tools','narration-startup-probe.ts'),'// stand-in; the node shim answers instead\n');
 // The real launcher, byte for byte.
 await writeFile(join(tree,'tools','launch-personal-v1.sh'),await readFile(launcher,'utf8'));
 const script=async (name:string,body:string):Promise<void>=>{
  const path=join(bin,name);
  await writeFile(path,body);
  await chmod(path,0o755);
 };
 // The inner launcher: ready once the state says so, and a stop is recorded, never hidden.
 await writeFile(join(tree,'tools','start-agent-runtime.sh'),[
  '#!/usr/bin/env bash',
  'case "$1" in',
  ' status) [[ -f "$FAKE_STATE/ready" ]] || exit 1',
  '  printf \'{"event":"host.status","instance":{"instance_id":"instance_0123456789abcdef0123456789abcdef","generation":1},"origin":"http://127.0.0.1:1","pid":1}\\n\'; exit 0;;',
  ' stop) printf \'stop\\n\' >>"$FAKE_STATE/stop.log"; exit 0;;',
  ' *) exit 1;;',
  'esac',
 ].join('\n')+'\n');
 await script('systemctl',[
  '#!/usr/bin/env bash',
  'if [[ "$*" == *is-active* ]]; then',
  ' printf \'is-active\\n\' >>"$FAKE_STATE/systemctl.log"',
  ' [[ -f "$FAKE_STATE/active" ]] || exit 3',
  ' exit 0',
  'fi',
  'printf \'%s\\n\' "$*" >>"$FAKE_STATE/systemctl.log"',
  'exit 0',
 ].join('\n')+'\n');
 await script('systemd-run',[
  '#!/usr/bin/env bash',
  'printf \'%s\\n\' "$*" >>"$FAKE_STATE/systemd-run.argv"',
  'printf \'run\\n\' >>"$FAKE_STATE/systemd-run.log"',
  '# Whatever answers afterwards was started with this declaration or a concurrent one.',
  'touch "$FAKE_STATE/active" "$FAKE_STATE/ready"',
  '[[ "${FAKE_SYSTEMD_RUN_SUCCEEDS:-1}" == "1" ]] || exit 1',
  'exit 0',
 ].join('\n')+'\n');
 await script('node',[
  '#!/usr/bin/env bash',
  'for arg in "$@"; do',
  ' case "$arg" in',
  '  *narration-startup-probe.ts)',
  '   if [[ "$*" == *compare* ]]; then printf \'compare\\n\' >>"$FAKE_STATE/probe.log"; printf \'%s\\n\' "$FAKE_VERDICT"; exit 0; fi',
  '   printf \'plan\\n\' >>"$FAKE_STATE/probe.log"',
  '   printf \'--setenv=NARRALENS_LOCAL_ASSETS_ROOT=/stand-in/input\\0\'; exit 0;;',
  '  --input-type=module) exit 0;;',
  ' esac',
  'done',
  'exec "$REAL_NODE" "$@"',
 ].join('\n')+'\n');
 return tree;
}

function launch(tree:string,state:string,runtime:string,scenario:LaunchScenario){
 const result=spawnSync('bash',[join(tree,'tools','launch-personal-v1.sh'),'start'],{
  cwd:tree,encoding:'utf8',timeout:180000,
  env:{
   PATH:join(tree,'bin')+':'+(process.env.PATH??''),
   HOME:tree,FAKE_STATE:state,FAKE_VERDICT:scenario.verdict,REAL_NODE:process.execPath,
   NARRALENS_PERSONAL_RUNTIME_ROOT:runtime,NARRALENS_PERSONAL_OPENFILM_ROOT:join(tree,'vendor-stub'),
   FAKE_SYSTEMD_RUN_SUCCEEDS:scenario.systemdRunSucceeds===false?'0':'1',
  },
 });
 return result;
}

it('checks the fingerprint of every ready runtime, including a concurrent systemd-run fallback',async()=>{
 const tree=await launcherTree();
 try{
  const scenarios:LaunchScenario[]=[
   // A concurrent launch already owns the unit: systemd-run fails, is-active succeeds.
   {systemdRunSucceeds:false,verdict:'mismatch'},
   {systemdRunSucceeds:false,verdict:'unverified'},
   {systemdRunSucceeds:false,verdict:'match'},
   // This launch provisioned the unit itself; it is verified like any other instance.
   {systemdRunSucceeds:true,verdict:'mismatch'},
   {systemdRunSucceeds:true,verdict:'match'},
   // The unit and its instance were already there.
   {unitAlreadyActive:true,verdict:'mismatch'},
   {unitAlreadyActive:true,verdict:'match'},
  ];
  for(const [index,scenario] of scenarios.entries()){
   const state=join(tree,'state',`case-${index}`);
   const runtime=join(tree,'runtime',`case-${index}`);
   await mkdir(state,{recursive:true});
   if(scenario.unitAlreadyActive){await writeFile(join(state,'active'),'');await writeFile(join(state,'ready'),'');}
   const result=launch(tree,state,runtime,scenario);
   if(scenario.verdict==='match'){
    expect(result.status,`case ${index}`).toBe(0);
    expect(result.stdout,`case ${index}`).toContain('"event":"host.status"');
   }else{
    // Nothing is reused on an unproven declaration, and nothing is stopped for it.
    expect(result.status,`case ${index}`).toBe(1);
    expect(result.stdout,`case ${index}`).toBe('');
    expect(result.stderr,`case ${index}`).toContain('Nothing was stopped and nothing was restarted.');
    expect(result.stderr,`case ${index}`).toContain('bash tools/launch-personal-v1.sh stop');
    expect(result.stderr,`case ${index}`).toContain(scenario.verdict==='mismatch'
     ?'A running instance carries a different narration configuration.'
     :'A running instance cannot prove which narration configuration it carries.');
    await expect(readFile(join(state,'stop.log'),'utf8'),`case ${index}`).rejects.toMatchObject({code:'ENOENT'});
   }
   // Every ready runtime went through the probe's verdict, whatever provisioned it.
   const probed=await readFile(join(state,'probe.log'),'utf8').catch(()=>'');
   expect(probed.split('\n').filter(Boolean),`case ${index}`).toContain('compare');
  }
 }finally{await rm(tree,{recursive:true,force:true});}
},600000);

it('writes the runtime fingerprint before the listener is opened',async()=>{
 const source=await readFile(entry,'utf8');
 const written=source.indexOf("writePrivateJson(root,'narration-startup-fingerprint.json'");
 const listening=source.indexOf('await host.listen(');
 expect(written).toBeGreaterThan(-1);
 expect(listening).toBeGreaterThan(-1);
 // The publication is awaited, so a ready instance has already published it.
 expect(written).toBeLessThan(listening);
 expect(source.slice(written-8,written)).toContain('await');
},60000);
