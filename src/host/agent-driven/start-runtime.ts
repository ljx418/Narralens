import {randomBytes} from 'node:crypto';
/** Private child entry. The launcher passes the kernel lock on fd9; never start unlocked. */
import {join,resolve} from 'node:path';
import {NarralensHost} from '../server.js';
import {ProjectCatalog} from '../projects/project-catalog.js';
import {CreationApplication} from './creation-application.js';
import {readNarrationStartupConfiguration,narrationStartupFingerprint,NARRATION_STARTUP_FINGERPRINT_FORMAT,NarrationConfigurationError} from './narration-startup-configuration.js';
import {runtimeRoot,beginRuntime,writePrivateJson,type RuntimeState} from './owned-runtime.js';
import {ServiceHealthRegistry,HEALTH_SAMPLE_INTERVAL_MS} from '../../launcher/health-registry.js';
import {validateAgentDefinition} from '../../contracts/agent-driven-validator.js';
import type {Instance} from '../../contracts/agent-driven-types.js';
async function start(){
 const [rootInput,vendorInput,portInput]=process.argv.slice(2);
 if(!rootInput||!vendorInput||!portInput||!/^\d+$/.test(portInput)||Number(portInput)>65535)throw new Error('INVALID_RUNTIME_ARGUMENTS');
 const root=runtimeRoot(rootInput),vendorRoot=resolve(vendorInput);
 // Refused before the runtime is opened: a partial or unusable narration declaration
 // leaves no instance, no lock takeover and no listener. The refusal names environment
 // variables and shapes only.
 const narration=readNarrationStartupConfiguration(process.env,root);
 // The safe fingerprint of what this instance was started with. It proves to a later
 // launcher that the running instance carries the configuration the operator declares
 // now; it is a digest only, so no declared value is published.
 const fingerprint=narrationStartupFingerprint(process.env,root);
 // A declared source root is the validated one, never the raw string: an empty
 // declaration is refused above instead of quietly assembling no local assets.
 const localAssetsSourceRoot=narration?.sourceRoot??(process.env.NARRALENS_LOCAL_ASSETS_ROOT?resolve(process.env.NARRALENS_LOCAL_ASSETS_ROOT):undefined);
 let identity:RuntimeState=await beginRuntime(root),app!:CreationApplication;
 await writePrivateJson(root,'narration-startup-fingerprint.json',{format:NARRATION_STARTUP_FINGERPRINT_FORMAT,instance_id:identity.instance_id,generation:identity.generation,declared:fingerprint.declared,fingerprint:fingerprint.fingerprint});
 const registry=new ServiceHealthRegistry();
 const operatorSecret=randomBytes(32).toString('base64url');
 const ttl=Number(process.env.NARRALENS_AGENT_TOKEN_TTL_MS??86400000);
 if(!Number.isSafeInteger(ttl)||ttl<1000||ttl>86400000)throw new Error('INVALID_RUNTIME_TOKEN_TTL');
 let credential:{token:string;expires_at:number}|undefined;
 let rotating:Promise<void>|undefined;
 let stopping=false;
 let rotationFailed=false;
 const rotate=()=>rotating??=(async()=>{
  if(stopping||credential&&credential.expires_at-Date.now()>ttl/4)return;
  const next=app.auth.issue({principal_id:'local-owner',channel:'authenticated',expires_at:Date.now()+ttl});
  try{await writePrivateJson(root,'connection.json',{format:'narralens.agent-connection@1',instance_id:identity.instance_id,generation:identity.generation,origin:host.origin,token:next.token,expires_at:next.principal.expires_at});}
  catch(error){app.auth.revoke(next.token);rotationFailed=true;throw error;}
  rotationFailed=false;credential={token:next.token,expires_at:next.principal.expires_at};
 })().finally(()=>{rotating=undefined;});
 let listening=false;
 const host=new NarralensHost({catalog:new ProjectCatalog(new Map()),dbPath:join(root,'host.sqlite'),snapshotsRoot:join(root,'snapshots'),adoptionStagingRoot:join(root,'adoption-stage'),migrationsRoot:join(root,'migrations'),derivedRoot:join(root,'derived'),openFilmVendorRoot:vendorRoot,isolatedStudioRuntimeRoot:join(root,'studio-runtime','generation-'+identity.generation),
  agentApplication:instance=>app=new CreationApplication(instance,{enableResearchProfile:process.env.NARRALENS_ENABLE_RESEARCH_PROFILE==='1',enableResearchProfileV2:process.env.NARRALENS_ENABLE_RESEARCH_PROFILE_V2==='1',createdRoot:join(root,'projects'),vendorRoot,nativeWorkspaceRoot:join(root,'native-workspaces'),nativeStage:{width:1920,height:1080},
   workbench:{principalId:'local-owner',operatorSecret},
   ...(localAssetsSourceRoot?{localAssets:{sourceRoot:localAssetsSourceRoot,storageRoot:join(root,'local-assets')}}:{}),
   ...(narration?{narration}:{}),
   instanceGeneration:()=>identity.generation,
   ...(process.env.NARRALENS_DELIVERY_ROOT?{deliveryRoot:process.env.NARRALENS_DELIVERY_ROOT}:{}),
   instance:()=>validateAgentDefinition<Instance>('Instance',{instance_id:identity.instance_id,generation:identity.generation,api_version:'agent.v1',contract_version:app?.productionCapabilities().length?'cp-a0-r4+personal-v1':'cp-a0-r4',capabilities:app?.productionCapabilities()??[],health:listening?(app?.productionReadiness().available?'ready':'degraded'):'starting'}),
   health:()=>registry.read(identity.instance_id),
  })});
 const sharedProviders = process.env.NARRALENS_OBSERVE_LOCAL_CREATIVE_PROVIDERS === '1';
 let providerSample: Promise<void> | undefined;
 const readSharedHealth = async (port: number, path: string): Promise<Record<string, unknown> | null> => {
  try {
   const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    signal: AbortSignal.timeout(1200), redirect: 'error',
   });
   if (!response.ok) return null;
   const payload: unknown = await response.json();
   return payload && typeof payload === 'object' && !Array.isArray(payload)
    ? payload as Record<string, unknown> : null;
  } catch {
   return null;
  }
 };
 const sampleSharedProviders = async () => {
  const [draqiva, comfy] = await Promise.all([
   readSharedHealth(8090, '/health'), readSharedHealth(8188, '/system_stats'),
  ]);
  const voiceService = draqiva?.service === 'draqiva' && draqiva.status === 'ok';
  const comfyService = Boolean(comfy?.system && Array.isArray(comfy.devices));
  const model = voiceService ? await readSharedHealth(8090, '/health/comfyui') : null;
  const modelConfigured = model?.status === 'ok' && typeof model.model_revision === 'string'
    && /^[a-zA-Z0-9._-]{1,80}$/.test(model.model_revision);
  const at = Date.now();
  for (const [id, ok, reason] of [
   ['draqiva', voiceService, voiceService ? 'provider_responding' : 'provider_unreachable'],
   ['comfyui', comfyService, comfyService ? 'provider_responding' : 'provider_unreachable'],
   ['model-cosyvoice3', modelConfigured, modelConfigured ? `configuration_verified:${model.model_revision}` : 'configuration_unverified'],
  ] as const) {
   registry.record({service_id:id, instance_id:identity.instance_id, ownership:'shared',
    state:ok ? 'ready' : 'degraded', reason, sampled_at_ms:at, metrics:[]});
  }
 };
 const sample=()=>{
  const at=Date.now();
  for(const service of [
   {id:'host',state:listening?'ready' as const:'starting' as const,reason:listening?'loopback_listener_bound':'starting'},
   {id:'openfilm',state:host.openFilmComposition?'ready' as const:'degraded' as const,reason:host.openFilmComposition?'pinned_parser_verified':'pinned_engine_unavailable'},
   {id:'credentials',state:!rotationFailed&&credential&&credential.expires_at>at?'ready' as const:'degraded' as const,reason:rotationFailed?'credential_rotation_failed':credential&&credential.expires_at>at?'credential_current':'credential_expired'},
   {id:'video-production',state:app.productionReadiness().available?'ready' as const:'degraded' as const,reason:app.productionReadiness().reason},
  ])registry.record({service_id:service.id,instance_id:identity.instance_id,ownership:'owned',state:service.state,reason:service.reason,sampled_at_ms:at,metrics:[]});
  if (sharedProviders && !providerSample) providerSample = sampleSharedProviders().finally(() => { providerSample = undefined; });
 };
 let sampler:ReturnType<typeof setInterval>|undefined;
 let rotator:ReturnType<typeof setInterval>|undefined;
 let shutdown:Promise<void>|undefined;
 const stop=()=>shutdown??=(async()=>{
  stopping=true;listening=false;if(sampler)clearInterval(sampler);if(rotator)clearInterval(rotator);await rotating?.catch(()=>undefined);await providerSample;
  await host.close();identity={...identity,state:'stopped'};await writePrivateJson(root,'instance.json',identity);
 })();
 for(const signal of ['SIGTERM','SIGINT'] as const)process.on(signal,()=>{void stop().then(()=>process.exit(0),()=>process.exit(1));});
 try{
  await host.listen(Number(portInput));listening=true;
  identity={...identity,state:'listening',origin:host.origin};
  await rotate();
  await writePrivateJson(root,'workbench-operator.json',{format:'narralens.workbench-operator@1',instance_id:identity.instance_id,generation:identity.generation,origin:host.origin,token:operatorSecret});
  await writePrivateJson(root,'instance.json',identity);
  sample();sampler=setInterval(sample,HEALTH_SAMPLE_INTERVAL_MS);sampler.unref();
  rotator=setInterval(()=>{void rotate().catch(()=>{registry.record({service_id:'credentials',instance_id:identity.instance_id,ownership:'owned',state:'degraded',reason:'credential_rotation_failed',sampled_at_ms:Date.now(),metrics:[]});});},Math.min(5000,Math.floor(ttl/4)));rotator.unref();
  process.stdout.write(JSON.stringify({event:'host.listening',instance_id:identity.instance_id,generation:identity.generation,pid:process.pid,origin:host.origin,health:app.productionReadiness().available?'ready':'degraded'})+'\n');
 }catch(error){await stop().catch(()=>undefined);throw error;}
}
void start().catch((error:unknown)=>{
 // A configuration refusal is reported with its cause. The cause names environment
 // variables and shapes only: no declared value is ever written here.
 const cause=error instanceof NarrationConfigurationError?':'+error.message+':'+error.detail:'';
 process.stderr.write('NARRALENS_RUNTIME_START_FAILED'+cause+'\n');process.exitCode=1;
});
