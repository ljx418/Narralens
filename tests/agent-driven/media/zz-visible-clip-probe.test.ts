import { describe, it } from 'vitest';
import { nativeSourceFixture } from '../integration/helpers/native-source-fixture.js';
import { CommittedSnapshotAuthority } from '../../../src/host/agent-driven/committed-snapshot-authority.js';

const VENDOR_ROOT = '/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm';
const MODE = process.env.COVER_PROBE_MODE as 'shorter' | 'longer' | 'tie' | undefined;

describe('probe', () => {
  it('prints the committed film facts', async () => {
    const native = await nativeSourceFixture({
      distinctVideoFrames: true,
      ...(MODE ? { secondVideoSegment: MODE } : {}),
    });
    try {
      const authority = new CommittedSnapshotAuthority(
        native.host.revisions, native.host.snapshots, native.app.creation, VENDOR_ROOT,
      );
      const lease = await authority.acquireNativeFacts(native.projectId, native.transactionId, 'owner');
      try {
        const facts = lease.facts;
        console.log('MODE', MODE ?? 'default');
        console.log('FPS', JSON.stringify(facts.geometry.fps));
        for (const asset of facts.geometry.assets) {
          console.log('ASSET', JSON.stringify({
            asset_id: asset.asset_id, path: asset.path, media_type: asset.media_type,
            duration_frames: asset.duration_frames, license: asset.license?.status,
          }));
        }
        const doc = facts.film_doc as { tracks?: readonly { clips?: readonly Record<string, unknown>[] }[] } | null;
        for (const track of doc?.tracks ?? []) {
          for (const clip of track.clips ?? []) {
            console.log('CLIP', JSON.stringify({ id: clip.id, src: clip.src, at: clip.at, time: clip.time }));
          }
        }
        const graph = facts.consumer_graph as { clips?: readonly Record<string, unknown>[] } | null;
        for (const clip of graph?.clips ?? []) {
          console.log('GRAPH', JSON.stringify({
            clip_id: clip.clip_id, kind: clip.kind, asset_id: clip.asset_id,
            start_frame: clip.start_frame, end_frame_exclusive: clip.end_frame_exclusive,
          }));
        }
      } finally {
        lease.release();
      }
    } finally {
      await native.close();
    }
  }, 600000);
});
