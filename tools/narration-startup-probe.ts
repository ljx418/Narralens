/**
 * Operator-configuration probe of the personal launcher.
 *
 * The launcher must hand the narration declaration to the isolated transient unit
 * explicitly, and must not reuse an already running instance that carries a different
 * declaration. Both need the real start-up parser, so this probe imports it instead of
 * re-implementing the rules in a shell.
 *
 * The customary local configuration file is read as data: it is never handed to a
 * shell, never expanded and never concatenated into a command. A declaration made in
 * the environment of this launch overrides the same name in the file.
 *
 * Two modes:
 *   plan    validate the declaration and write NUL-delimited `--setenv=NAME=VALUE`
 *           elements for the transient unit to stdout. Nothing is started, created or
 *           locked by this mode.
 *   compare validate the declaration and compare its safe fingerprint with the one the
 *           running instance published. Prints `match`, `mismatch` or `unverified`.
 *
 * No declared value is ever written to stdout, stderr or a file of this probe; a
 * refusal names the variable and the shape that failed.
 */
import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readPrivateJson} from '../src/host/agent-driven/owned-runtime.js';
import {
  NarrationConfigurationError,NARRATION_CONFIGURATION_FILE_ENVIRONMENT,
  NARRATION_CONFIGURATION_FILE_MAX_BYTES,NARRATION_CONFIGURATION_FILE_RELATIVE,
  NARRATION_CONFIGURATION_NAMES,NARRATION_SOURCE_ROOT_ENVIRONMENT,
  NARRATION_STARTUP_FINGERPRINT_FORMAT,narrationStartupFingerprint,
  parseOperatorConfigurationFile,
} from '../src/host/agent-driven/narration-startup-configuration.js';

const REFUSED='NARRALENS_PERSONAL_NARRATION_CONFIGURATION_REFUSED';

interface Options {
  readonly mode:'plan'|'compare';
  readonly runtimeRoot:string;
  readonly defaultAssetsRoot:string;
  readonly statusFile?:string;
}

function options(argv:string[]):Options{
  const [mode,...rest]=argv;
  if(mode!=='plan'&&mode!=='compare')throw new Error('INVALID_PROBE_ARGUMENTS');
  if(rest.length%2!==0)throw new Error('INVALID_PROBE_ARGUMENTS');
  let runtimeRoot:string|undefined,defaultAssetsRoot:string|undefined,statusFile:string|undefined;
  for(let i=0;i<rest.length;i+=2){
    const name=rest[i],value=rest[i+1]!;
    if(name==='--runtime-root')runtimeRoot=value;
    else if(name==='--default-assets-root')defaultAssetsRoot=value;
    else if(name==='--status-json')statusFile=value;
    else throw new Error('INVALID_PROBE_ARGUMENTS');
  }
  if(!runtimeRoot||!defaultAssetsRoot)throw new Error('INVALID_PROBE_ARGUMENTS');
  if(mode==='compare'&&!statusFile)throw new Error('INVALID_PROBE_ARGUMENTS');
  return {mode,runtimeRoot,defaultAssetsRoot,...(statusFile===undefined?{}:{statusFile})};
}

/** The customary local configuration file, or the explicitly declared one. */
export function configurationFilePath(env:NodeJS.ProcessEnv=process.env):string{
  const explicit=env[NARRATION_CONFIGURATION_FILE_ENVIRONMENT];
  if(explicit!==undefined){
    if(!explicit.trim())throw new NarrationConfigurationError(`invalid=${NARRATION_CONFIGURATION_FILE_ENVIRONMENT}(empty)`);
    return explicit;
  }
  const base=env.XDG_CONFIG_HOME?.trim()?env.XDG_CONFIG_HOME:join(homedir(),'.config');
  return join(base,NARRATION_CONFIGURATION_FILE_RELATIVE);
}

/**
 * The declaration this launch carries: the file, overridden by the environment of the
 * launch itself. An absent file is not a refusal; a file that is not a plain private
 * regular file of this operator is.
 */
export function declaredEnvironment(env:NodeJS.ProcessEnv=process.env):NodeJS.ProcessEnv{
  const declared:NodeJS.ProcessEnv={};
  const path=configurationFilePath(env);
  let stat;
  try{stat=lstatSync(path);}
  catch(error){
    // An absent file is not a refusal; the environment of this launch still counts.
    if(!(error&&typeof error==='object'&&'code' in error&&error.code==='ENOENT'))throw error;
  }
  if(stat){
    if(!stat.isFile()||stat.isSymbolicLink()||stat.uid!==process.getuid?.()||(stat.mode&0o022)!==0)throw new NarrationConfigurationError(`invalid=${NARRATION_CONFIGURATION_FILE_ENVIRONMENT}(not_a_private_regular_file)`);
    if(stat.size>NARRATION_CONFIGURATION_FILE_MAX_BYTES)throw new NarrationConfigurationError(`invalid=${NARRATION_CONFIGURATION_FILE_ENVIRONMENT}(too_large)`);
    Object.assign(declared,parseOperatorConfigurationFile(readFileSync(path,'utf8')));
  }
  for(const name of NARRATION_CONFIGURATION_NAMES){
    if(env[name]!==undefined)declared[name]=env[name];
  }
  return declared;
}

function runningInstance(statusFile:string):{instance_id:string;generation:number}{
  const parsed:unknown=JSON.parse(readFileSync(statusFile,'utf8'));
  if(!parsed||typeof parsed!=='object')throw new Error('INVALID_STATUS_PAYLOAD');
  const instance=(parsed as {instance?:unknown}).instance;
  if(!instance||typeof instance!=='object')throw new Error('INVALID_STATUS_PAYLOAD');
  const {instance_id:instanceId,generation}=(instance as {instance_id?:unknown;generation?:unknown});
  if(typeof instanceId!=='string'||!/^instance_[a-f0-9]{32}$/.test(instanceId)||!Number.isSafeInteger(generation)||(generation as number)<1)throw new Error('INVALID_STATUS_PAYLOAD');
  return {instance_id:instanceId,generation:generation as number};
}

function main():void{
  const config=options(process.argv.slice(2));
  const declared=declaredEnvironment();
  // A source root is only defaulted when the operator declared none at all; a declared
  // but empty one stays empty and is refused by the parser below.
  if(declared[NARRATION_SOURCE_ROOT_ENVIRONMENT]===undefined)declared[NARRATION_SOURCE_ROOT_ENVIRONMENT]=config.defaultAssetsRoot;
  const expected=narrationStartupFingerprint(declared,config.runtimeRoot);

  if(config.mode==='plan'){
    const elements:string[]=[];
    for(const name of NARRATION_CONFIGURATION_NAMES){
      const value=declared[name];
      if(value!==undefined)elements.push(`--setenv=${name}=${value}`);
    }
    process.stdout.write(elements.join('\0')+(elements.length?'\0':''));
    return;
  }

  let verdict='unverified';
  try{
    const running=runningInstance(config.statusFile!);
    const published=readPrivateJson(config.runtimeRoot,'narration-startup-fingerprint.json') as
      {format?:unknown;instance_id?:unknown;generation?:unknown;declared?:unknown;fingerprint?:unknown}|null;
    if(published!==null
      &&published.format===NARRATION_STARTUP_FINGERPRINT_FORMAT
      &&published.instance_id===running.instance_id&&published.generation===running.generation
      &&typeof published.declared==='boolean'&&(published.fingerprint===null||typeof published.fingerprint==='string')){
      const same=published.declared===expected.declared
        &&(expected.fingerprint===null?published.fingerprint===null:published.fingerprint===expected.fingerprint);
      verdict=same?'match':'mismatch';
    }
  }catch{verdict='unverified';}
  process.stdout.write(verdict+'\n');
}

/** Run only when this file is the entry; importing it for a test starts nothing. */
function isEntry():boolean{
  try{return !!process.argv[1]&&realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url));}
  catch{return false;}
}

if(isEntry()){
  try{
    main();
  }catch(error:unknown){
    // Names and shapes only. A declared value is never written here.
    if(error instanceof NarrationConfigurationError){
      process.stderr.write(`${REFUSED}:${error.message}:${error.detail}\n`);
      process.exitCode=2;
    }else{
      process.stderr.write(`${REFUSED}:${error instanceof Error?error.message:'UNKNOWN'}\n`);
      process.exitCode=1;
    }
  }
}
