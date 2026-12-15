import type { NarralensHost } from '../server.js';
import { NativeAckStore } from '../m5/native-ack-store.js';
import { NativeObservationService,type NativeObservationSessionBinding,type NativeSelectionMappingPort } from '../m5/native-observation.js';
import { OpenFilmNativeExpected, nativeExpectedApprovalFromPin, nativeExpectedLibraryLoader,
  type NativeExpectedLibrary } from '../m5/openfilm-native-expected.js';
import { CreatedNativeSourceReader, WorkspaceMembershipChanged } from './created-native-source-reader.js';
import type { CreatedNativeWorkspaceService } from './created-native-workspace.js';
import type { CommittedSnapshotAuthority } from './committed-snapshot-authority.js';
import type { ProjectCreationStore } from '../projects/project-creation-store.js';
import { nativeReadFailureDiagnostic } from './native-read-diagnostic.js';

/** Production composition of the already implemented native observation chain.
 * The editor is observed, never treated as its own expected-value authority. The
 * shared lazy loader avoids two simultaneous copies/removals of the same build. */
export class CreatedNativeObservation {
  readonly service: NativeObservationService;
  readonly readCaptions:(binding:NativeObservationSessionBinding)=>Promise<unknown>;
  /** The existing Host-only mapper port, also used for bounded-read verification. */
  readonly selectionMapping:NativeSelectionMappingPort;
  #library: Promise<NativeExpectedLibrary> | undefined;
  #reader: Promise<CreatedNativeSourceReader> | undefined;
  #readerInstance: CreatedNativeSourceReader | undefined;
  #closed = false;
  #closing: Promise<void> | undefined;

  constructor(options: { host: NarralensHost; creation: ProjectCreationStore;
    authority: CommittedSnapshotAuthority; workspaces: CreatedNativeWorkspaceService; privateRoot: string; currentHostGeneration?:()=>number }) {
    const approved = nativeExpectedApprovalFromPin();
    const loader = nativeExpectedLibraryLoader({ runtimeRoot: options.privateRoot });
    const library = () => {
      if (this.#closed) return Promise.reject(new Error('NATIVE_OBSERVATION_CLOSED'));
      return this.#library ??= loader.load(approved);
    };
    const reader = () => {
      if (this.#closed) return Promise.reject(new Error('NATIVE_OBSERVATION_CLOSED'));
      return this.#reader ??= library().then(value => {
        if (this.#closed) throw new Error('NATIVE_OBSERVATION_CLOSED');
        this.#readerInstance=new CreatedNativeSourceReader({ authority: options.authority, workspaces: options.workspaces, library: value, currentHostGeneration:options.currentHostGeneration??(()=>1) });
        return this.#readerInstance;
      });
    };
    // Return the pinned captions consumer's independently proved result. Never proxy
    // upstream GET captions: its implicit ffprobe may write an ungoverned cache.
    const readCaptions=async(binding:NativeObservationSessionBinding)=>{
      const source=await reader();
      const input={binding:{...binding,selection_version:0}};
      const facts=await source.readSource(input).catch((error:unknown)=>{
        // Studio can finish writing probe cache entries during the first read.
        // Discard the failed proof and acquire both trees anew, at most once.
        if(!(error instanceof WorkspaceMembershipChanged)||source.diagnosticState.cleanup_uncertain||
           this.#closed||binding.isCurrent()!==true)throw error;
        return source.readSource(input);
      });
      let primary:unknown;
      try{
        if(!facts.verifyClosure()||!binding.isCurrent())throw new Error('NATIVE_CAPTIONS_STALE');
        if(facts.captions.state!=='present')throw new Error('NATIVE_CAPTIONS_UNPROVEN');
        return facts.captions.value;
      }catch(error){primary=error;throw error;}finally{
        const failures:unknown[]=[];for(const handle of facts.retained)try{handle.close();}catch(error){failures.push(error);}
        if(failures.length)throw new AggregateError(primary===undefined?failures:[primary,...failures],'NATIVE_CAPTIONS_CLEANUP_FAILED',{cause:primary});
      }
    };
    this.readCaptions=async binding=>{
      try{return await readCaptions(binding);}catch(error){
        // Diagnostics must never replace the original refusal, even if stderr fails.
        try{console.error(JSON.stringify({event:'native.captions_read_failed',
          host_generation:binding.instance_generation,project_revision:binding.revision,
          ...nativeReadFailureDiagnostic(error),reader:this.#readerInstance?.diagnosticState??null}));}catch{}
        throw error;
      }
    };
    const expected = new OpenFilmNativeExpected({ approved, loader: { load: library },
      source: { readSource: async input => (await reader()).readSource(input) } });
    this.selectionMapping = Object.freeze<NativeSelectionMappingPort>({mapSelection: async ({ binding, selection }) => {
        if (this.#closed || !binding.isCurrent()) return null;
        // A playhead/time/empty selection cannot map to a producer shot. Refuse it
        // before acquiring or synchronously verifying an entire media closure.
        if (selection.range != null || !selection.refs.length
          || selection.refs.some(ref => !['clip', 'layer'].includes(ref.kind))) return null;
        const current = options.host.revisions.activeCommit(binding.project_id), owner = options.creation.ownerOf(binding.project_id);
        if (!current || !owner || current.revision !== binding.revision || current.snapshot_id !== binding.snapshot_id
          || current.source_digest !== binding.source_digest) return null;
        const held = await options.authority.acquireNativeFacts(binding.project_id, current.transaction_id, owner);
        try {
          const graph = held.facts.consumer_graph as { clips?: unknown };
          if (!Array.isArray(graph?.clips)) return null;
          const consumers: unknown[] = graph.clips;
          const ids = selection.refs.map(ref => ref.clipId ?? ref.id);
          const clips = ids.map(id => consumers.find(clip => !!clip && typeof clip === 'object'
            && (clip as Record<string, unknown>)['clip_id'] === id)) as Array<Record<string, unknown> | undefined>;
          if (clips.some(clip => !clip || typeof clip['shot_id'] !== 'string'
            || !Number.isSafeInteger(clip['start_frame']) || !Number.isSafeInteger(clip['end_frame_exclusive']))) return null;
          if (!held.assertCurrent() || !binding.isCurrent() || this.#closed) return null;
          return { shot_ids: [...new Set(clips.map(clip => clip!['shot_id'] as string))],
            start_frame: Math.min(...clips.map(clip => clip!['start_frame'] as number)),
            end_frame_exclusive: Math.max(...clips.map(clip => clip!['end_frame_exclusive'] as number)) };
        } finally { held.release(); }
      }});
    this.service = new NativeObservationService({ackStore:new NativeAckStore({revisions:options.host.revisions}),expected,selectionMapping:this.selectionMapping});
  }

  close(): Promise<void> {
    this.#closed = true;
    return this.#closing ??= (async () => {
      const failures: unknown[] = [];
      try { this.service.close(); } catch (error) { failures.push(error); }
      if (this.#reader) {
        let reader: CreatedNativeSourceReader | undefined;
        try { reader = await this.#reader; } catch { /* no reader was created */ }
        if (reader) try { await reader.close(); } catch (error) { failures.push(error); }
      } else if (this.#library) {
        // An in-flight import is not abandoned during shutdown.
        await this.#library.catch(() => undefined);
      }
      if (failures.length) throw new AggregateError(failures, 'NATIVE_OBSERVATION_CLEANUP_FAILED');
    })();
  }
}
