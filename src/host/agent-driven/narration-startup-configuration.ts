import {createHash} from 'node:crypto';
import {join} from 'node:path';

/**
 * Start-up configuration of the narration candidate operation.
 *
 * The Host operator declares the provider in the environment of the owned runtime; a
 * request may never name a service, a voice or a path. Nothing declared here is ever
 * written to a log line, an error message or a health reason: a refusal names the
 * environment variable and the shape that failed, never its value.
 *
 * A launcher may read the same declaration from the customary local configuration
 * file and pass it explicitly; the file is parsed as data and never executed.
 *
 * Absent configuration is not an error — the runtime then starts exactly as it did
 * before and the operation stays unavailable.
 */

/** The four values a narration provider cannot be reached without. */
export const NARRATION_REQUIRED_ENVIRONMENT = Object.freeze([
  'NARRALENS_NARRATION_BASE_URL',
  'NARRALENS_NARRATION_VOICE_ID',
  'NARRALENS_NARRATION_AUTHORIZATION_PURPOSE',
  'NARRALENS_NARRATION_MODEL_REVISION',
] as const);

/** The two bounded-wait knobs. Both are optional; both stay inside the existing
 * transport timeouts, so no global timeout is ever widened. */
export const NARRATION_OPTIONAL_ENVIRONMENT = Object.freeze([
  'NARRALENS_NARRATION_WAIT_MS',
  'NARRALENS_NARRATION_POLL_MS',
] as const);

/** The source root the candidate is published into. Narration cannot be enabled
 * without it, because a candidate has nowhere to land. */
export const NARRATION_SOURCE_ROOT_ENVIRONMENT = 'NARRALENS_LOCAL_ASSETS_ROOT';

export const NARRATION_WAIT_MS_BOUNDS = Object.freeze({min:1,max:60_000});
export const NARRATION_POLL_MS_BOUNDS = Object.freeze({min:0,max:10_000});

/** A start-up configuration refusal. `detail` carries environment variable names and
 * shape words only. */
export class NarrationConfigurationError extends Error {
  constructor(readonly detail:string){
    super('INVALID_NARRATION_CONFIGURATION');
    this.name='NarrationConfigurationError';
  }
}

export interface NarrationStartupConfiguration {
  readonly baseUrl:string;
  readonly voiceId:string;
  readonly authorizationPurpose:string;
  readonly modelRevision:string;
  /** The private labour directory, always inside the runtime root. */
  readonly attemptRoot:string;
  /** The declared source root a candidate is published into. Never empty: the
   * assembly below reads exactly this value, so an empty declaration can no longer
   * turn a configured runtime silently into an unconfigured one. */
  readonly sourceRoot:string;
  readonly waitBudgetMs?:number;
  readonly pollIntervalMs?:number;
}

/** Literal loopback addresses only. A name such as `localhost` is refused even
 * though it normally resolves to loopback: the start-up gate and the adapter must
 * prove that the socket connects back to this machine, and a URL allow-list cannot
 * promise that for a name whose resolution this Host does not control. */
const LOOPBACK_HOSTS=new Set(['127.0.0.1','[::1]']);
const VOICE_ID=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const MODEL_REVISION=/^[a-zA-Z0-9._-]{1,80}$/;
const CONTROL_CHARACTERS=/[\u0000-\u001f\u007f]/;

function invalid(name:string,shape:string):NarrationConfigurationError{
  return new NarrationConfigurationError(`invalid=${name}(${shape})`);
}

function requiredText(env:NodeJS.ProcessEnv,name:string):string{
  const value=env[name];
  if(value===undefined)throw new NarrationConfigurationError(`missing=${name}`);
  const trimmed=value.trim();
  if(!trimmed)throw invalid(name,'empty');
  return trimmed;
}

function boundedInteger(env:NodeJS.ProcessEnv,name:string,bounds:{readonly min:number;readonly max:number}):number|undefined{
  const value=env[name];
  if(value===undefined)return undefined;
  const trimmed=value.trim();
  if(!/^\d+$/.test(trimmed))throw invalid(name,`not_an_integer_${bounds.min}_${bounds.max}`);
  const parsed=Number(trimmed);
  if(!Number.isSafeInteger(parsed)||parsed<bounds.min||parsed>bounds.max)throw invalid(name,`out_of_range_${bounds.min}_${bounds.max}`);
  return parsed;
}

/**
 * Read the operator-declared narration configuration.
 *
 * Returns `undefined` when no narration variable is declared at all, which keeps the
 * previous runtime behaviour byte for byte. Any partial declaration is a refusal that
 * names exactly what is missing or unusable.
 */
export function readNarrationStartupConfiguration(env:NodeJS.ProcessEnv,runtimeRoot:string):NarrationStartupConfiguration|undefined{
  const declared=[...NARRATION_REQUIRED_ENVIRONMENT,...NARRATION_OPTIONAL_ENVIRONMENT].filter(name=>env[name]!==undefined);
  if(declared.length===0)return undefined;
  const missing=NARRATION_REQUIRED_ENVIRONMENT.filter(name=>env[name]===undefined);
  if(missing.length)throw new NarrationConfigurationError('missing='+missing.join(','));
  const declaredRoot=env[NARRATION_SOURCE_ROOT_ENVIRONMENT];
  if(declaredRoot===undefined)throw new NarrationConfigurationError(`missing=${NARRATION_SOURCE_ROOT_ENVIRONMENT}`);
  // Declared but empty is a refusal, never a silent fall-back: an assembly that tests
  // the declared string for truthiness would otherwise turn this configuration off.
  const sourceRoot=declaredRoot.trim();
  if(!sourceRoot)throw invalid(NARRATION_SOURCE_ROOT_ENVIRONMENT,'empty');
  if(CONTROL_CHARACTERS.test(sourceRoot))throw invalid(NARRATION_SOURCE_ROOT_ENVIRONMENT,'unusable_shape');

  const baseUrl=requiredText(env,'NARRALENS_NARRATION_BASE_URL');
  let url:URL;
  try{url=new URL(baseUrl);}catch{throw invalid('NARRALENS_NARRATION_BASE_URL','not_a_url');}
  // The adapter refuses anything but a loopback http origin; the start-up gate refuses
  // it earlier so a misconfigured runtime never opens a listener.
  if(url.protocol!=='http:'||!LOOPBACK_HOSTS.has(url.hostname)||url.username||url.password||url.search||url.hash
    ||(url.pathname!==''&&url.pathname!=='/'))throw invalid('NARRALENS_NARRATION_BASE_URL','not_a_loopback_http_origin');

  const voiceId=requiredText(env,'NARRALENS_NARRATION_VOICE_ID');
  if(!VOICE_ID.test(voiceId))throw invalid('NARRALENS_NARRATION_VOICE_ID','unusable_shape');
  const authorizationPurpose=requiredText(env,'NARRALENS_NARRATION_AUTHORIZATION_PURPOSE');
  if(authorizationPurpose.length>128||CONTROL_CHARACTERS.test(authorizationPurpose))throw invalid('NARRALENS_NARRATION_AUTHORIZATION_PURPOSE','unusable_shape');
  const modelRevision=requiredText(env,'NARRALENS_NARRATION_MODEL_REVISION');
  if(!MODEL_REVISION.test(modelRevision))throw invalid('NARRALENS_NARRATION_MODEL_REVISION','unusable_shape');

  const waitBudgetMs=boundedInteger(env,'NARRALENS_NARRATION_WAIT_MS',NARRATION_WAIT_MS_BOUNDS);
  const pollIntervalMs=boundedInteger(env,'NARRALENS_NARRATION_POLL_MS',NARRATION_POLL_MS_BOUNDS);
  return {
    baseUrl:url.origin,voiceId,authorizationPurpose,modelRevision,
    attemptRoot:join(runtimeRoot,'narration-attempts'),sourceRoot,
    ...(waitBudgetMs===undefined?{}:{waitBudgetMs}),
    ...(pollIntervalMs===undefined?{}:{pollIntervalMs}),
  };
}

/** Every name an operator may declare for this operation, in one frozen list. */
export const NARRATION_CONFIGURATION_NAMES=Object.freeze([
  ...NARRATION_REQUIRED_ENVIRONMENT,...NARRATION_OPTIONAL_ENVIRONMENT,NARRATION_SOURCE_ROOT_ENVIRONMENT,
] as const);

/** The customary local configuration file. The launcher may point at another one. */
export const NARRATION_CONFIGURATION_FILE_ENVIRONMENT='NARRALENS_PERSONAL_CONFIGURATION_FILE';
/** The file the launcher uses when no explicit path is declared. */
export const NARRATION_CONFIGURATION_FILE_RELATIVE='narralens/personal-v1.env';
/** A configuration file is an operator statement, never an input stream. */
export const NARRATION_CONFIGURATION_FILE_MAX_BYTES=65_536;

/** Format of the private fingerprint file the running runtime publishes. */
export const NARRATION_STARTUP_FINGERPRINT_FORMAT='narralens.narration-startup-fingerprint@1';

export interface NarrationStartupFingerprint {
  /** False when no narration variable is declared at all: the runtime then starts
   * exactly as it did before. */
  readonly declared:boolean;
  /** A digest of the declared configuration, or null when nothing is declared. It
   * proves that two declarations are the same one; it never reveals a value. */
  readonly fingerprint:string|null;
}

/**
 * The safe fingerprint of an operator declaration.
 *
 * A launcher uses it to prove that an already running instance was started with the
 * configuration the operator declares now. Only the digest is ever published; the
 * declared values stay inside the environment that declared them.
 */
export function narrationStartupFingerprint(env:NodeJS.ProcessEnv,runtimeRoot:string):NarrationStartupFingerprint{
  const configuration=readNarrationStartupConfiguration(env,runtimeRoot);
  if(configuration===undefined)return {declared:false,fingerprint:null};
  const canonical=JSON.stringify({
    format:NARRATION_STARTUP_FINGERPRINT_FORMAT,
    baseUrl:configuration.baseUrl,voiceId:configuration.voiceId,
    authorizationPurpose:configuration.authorizationPurpose,modelRevision:configuration.modelRevision,
    sourceRoot:configuration.sourceRoot,
    waitBudgetMs:configuration.waitBudgetMs??null,pollIntervalMs:configuration.pollIntervalMs??null,
  });
  return {declared:true,fingerprint:createHash('sha256').update(canonical).digest('hex')};
}

/**
 * Read the customary local configuration file as data.
 *
 * The file is never handed to a shell, never expanded and never concatenated into a
 * command: each line must be a plain `NAME=VALUE` assignment, optionally written
 * `export NAME=VALUE`, and one optional pair of surrounding double quotes is removed
 * without any escape processing. An unknown name, a duplicate name, an unusable line
 * or a control character is a refusal that names the line, never the value.
 */
export function parseOperatorConfigurationFile(text:string):Record<string,string>{
  const values:Record<string,string>={};
  const file=NARRATION_CONFIGURATION_FILE_ENVIRONMENT;
  for(const [index,raw] of text.split('\n').entries()){
    const line=raw.replace(/\r$/,'').trim();
    if(!line||line.startsWith('#'))continue;
    const assignment=/^(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if(!assignment)throw new NarrationConfigurationError(`invalid=${file}(line_${index+1}_not_an_assignment)`);
    const name=assignment[1]!;
    if(!(NARRATION_CONFIGURATION_NAMES as readonly string[]).includes(name))throw new NarrationConfigurationError(`invalid=${file}(line_${index+1}_unknown_name)`);
    if(Object.prototype.hasOwnProperty.call(values,name))throw new NarrationConfigurationError(`invalid=${file}(line_${index+1}_duplicate_name)`);
    let value=assignment[2]!.trim();
    if(value.length>=2&&value.startsWith('"')&&value.endsWith('"'))value=value.slice(1,-1);
    if(CONTROL_CHARACTERS.test(value))throw new NarrationConfigurationError(`invalid=${file}(line_${index+1}_unusable_value)`);
    values[name]=value;
  }
  return values;
}
