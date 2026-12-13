import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import { NarrationSubmissionLedgerStore } from '../../../src/host/media/narration-ledger.js';
import { NarrationProviderError, type NarrationSubmissionIntent } from '../../../src/host/media/narration-provider.js';

/** A second connection in its own process, so a claim race is a real race and not
 * two synchronous calls in one thread. Prints one JSON object on stdout. */

const [databasePath, projectId, intentJson] = process.argv.slice(2);
let revisions: RevisionStore | undefined;
try {
  revisions = new RevisionStore(databasePath as string);
  const ledger = new NarrationSubmissionLedgerStore({ revisions, project_id: projectId as string });
  const claim = ledger.claimIntent(JSON.parse(intentJson as string) as NarrationSubmissionIntent);
  process.stdout.write(JSON.stringify({ outcome: claim.outcome }));
} catch (error) {
  process.stdout.write(JSON.stringify({
    outcome: 'error',
    code: error instanceof NarrationProviderError ? error.code : 'UNKNOWN',
  }));
} finally {
  try { revisions?.close(); } catch { /* already closed */ }
}
