import type { NarralensHost } from '../server.js';
import type { ProjectCreationStore } from '../projects/project-creation-store.js';
import type { LocalAssetRegistry } from './local-asset-registry.js';
import type { CreatedTaskStore } from './created-task-store.js';
import type { PreparedDraftVerifier } from './prepared-draft-verifier.js';
import type { CreatedSourceSelectionPort } from './created-source-publisher.js';
import type { CreatedRunAuthorityOptions } from './created-run-authority.js';
import { CreativeProjectAuthority } from './creative-project-authority.js';
import { CreatedPreparedSourceStore } from './created-prepared-source-store.js';
import { CreatedSourceImpactStore } from './created-source-impact-store.js';
import { CreatedSourceFactsReader } from './created-source-facts-reader.js';
import { CreatedSourceChangeService } from './created-source-change-service.js';
import { CreatedSourceAdoptionService } from './created-source-adoption-service.js';
import { CreatedSourceRecovery } from './created-source-recovery.js';
import { CreatedRunAuthority } from './created-run-authority.js';

/** Composition only: all authority remains in the existing services/connection.
 * No new approval, transaction state, source path input or default allow. */
export class CreatedSourceApplication {
  readonly prepared: CreatedPreparedSourceStore;
  readonly impacts: CreatedSourceImpactStore;
  readonly facts: CreatedSourceFactsReader;
  readonly changes: CreatedSourceChangeService;
  readonly adoptions: CreatedSourceAdoptionService;
  readonly recovery: CreatedSourceRecovery;
  readonly reviewAuthority: CreatedRunAuthority;
  #closing: Promise<void> | undefined;
  constructor(options: { researchEnabled?:boolean;host: NarralensHost; creation: ProjectCreationStore; tasks: CreatedTaskStore;
    assets: LocalAssetRegistry; verifier: PreparedDraftVerifier; selection: CreatedSourceSelectionPort;
    stageDomainRoot: string; privateRoot: string; createdRoot: string;
    sessionGuard: NonNullable<CreatedRunAuthorityOptions['sessionGuard']> }) {
    const authority = new CreativeProjectAuthority(options.creation);
    this.prepared = new CreatedPreparedSourceStore(options.host.revisions);
    this.impacts = new CreatedSourceImpactStore(options.host.revisions, options.host.impacts);
    const facts = { researchEnabled:options.researchEnabled===true,host: options.host, authority, tasks: options.tasks, assets: options.assets,
      verifier: options.verifier, selection: options.selection, stageDomainRoot: options.stageDomainRoot };
    this.facts = new CreatedSourceFactsReader({ ...facts, prepared: this.prepared });
    this.reviewAuthority = new CreatedRunAuthority({ prepared: facts, sessionGuard: options.sessionGuard,
      prepareExpiredReview: (input, principal) => this.changes.prepare(input, principal) });
    this.changes = new CreatedSourceChangeService({ host: options.host, authority, prepared: this.prepared,
      impacts: this.impacts, facts: this.facts });
    this.adoptions = new CreatedSourceAdoptionService({ ...options, authority, prepared: this.prepared,
      impacts: this.impacts, facts: this.facts });
    this.recovery = new CreatedSourceRecovery(options);
  }
  recoverBeforeGeneric() { return this.recovery.recoverOnStart(); }
  close(): Promise<void> {
    return this.#closing ??= (async () => {
      const failures: unknown[] = [];
      for (const owner of [this.reviewAuthority, this.adoptions, this.recovery, this.facts])
        try { await owner.close(); } catch (error) { failures.push(error); }
      if (failures.length) throw new AggregateError(failures, 'CREATED_SOURCE_CLEANUP_FAILED');
    })();
  }
}
