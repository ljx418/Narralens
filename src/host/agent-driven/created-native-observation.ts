import type { NarralensHost } from '../server.js';
import { NativeAckStore } from '../m5/native-ack-store.js';
import { NativeObservationService } from '../m5/native-observation.js';
import { OpenFilmNativeExpected, nativeExpectedApprovalFromPin, nativeExpectedLibraryLoader,
  type NativeExpectedLibrary } from '../m5/openfilm-native-expected.js';
import { CreatedNativeSourceReader } from './created-native-source-reader.js';
import type { CreatedNativeWorkspaceService } from './created-native-workspace.js';
import type { CommittedSnapshotAuthority } from './committed-snapshot-authority.js';
import type { ProjectCreationStore } from '../projects/project-creation-store.js';

/** Production composition of the already implemented native observation chain.
 * The editor is observed, never treated as its own expected-value authority. The
 * shared lazy loader avoids two simultaneous copies/removals of the same build. */
export class CreatedNativeObservation {
  readonly service: NativeObservationService;
  #library: Promise<NativeExpectedLibrary> | undefined;
  #reader: Promise<CreatedNativeSourceReader> | undefined;
  #closed = false;
  #closing: Promise<void> | undefined;

  constructor(options: { host: NarralensHost; creation: ProjectCreationStore;
    authority: CommittedSnapshotAuthority; workspaces: CreatedNativeWorkspaceService; privateRoot: string }) {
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
        return new CreatedNativeSourceReader({ authority: options.authority, workspaces: options.workspaces, library: value });
      });
    };
    const expected = new OpenFilmNativeExpected({ approved, loader: { load: library },
      source: { readSource: async input => (await reader()).readSource(input) } });
    this.service = new NativeObservationService({ ackStore: new NativeAckStore({ revisions: options.host.revisions }), expected,
      selectionMapping: { mapSelection: async ({ binding, selection }) => {
        if (this.#closed || !binding.isCurrent()) return null;
        const current = options.host.revisions.activeCommit(binding.project_id), owner = options.creation.ownerOf(binding.project_id);
        if (!current || !owner || current.revision !== binding.revision || current.snapshot_id !== binding.snapshot_id
          || current.source_digest !== binding.source_digest) return null;
        const held = await options.authority.acquireNativeFacts(binding.project_id, current.transaction_id, owner);
        try {
          const graph = held.facts.consumer_graph as { clips?: unknown };
          if (!Array.isArray(graph?.clips)) return null;
          const consumers: unknown[] = graph.clips;
          // Only explicit clip selections supported by the committed producer graph.
          // Time/file/subtitle guesses do not become shot identity.
          if (selection.range != null || !selection.refs.length
            || selection.refs.some(ref => !['clip', 'layer'].includes(ref.kind))) return null;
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
      } } });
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
