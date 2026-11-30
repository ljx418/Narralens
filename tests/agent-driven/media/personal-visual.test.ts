import { afterEach, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { preparePersonalVisual } from '../../../src/host/media/personal-visual.js';

const exec = promisify(execFile), roots: string[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });
async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'narralens-visual-')); roots.push(root);
  const source = join(root, 'source.mp4');
  await exec('ffmpeg', ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=96x64:rate=30',
    '-frames:v', '45', '-c:v', 'libx264', '-threads', '1', source]);
  const bytes = await readFile(source);
  const input = { source_path: source, expected_sha256: createHash('sha256').update(bytes).digest('hex'),
    kind: 'video' as const, frame_count: 15, start_seconds: 0.5, attempt_root: join(root, 'attempt'), provenance_ref: 'generated-test-pattern-not-production-media' };
  return { root, source, bytes, input };
}
it('actually decodes a trimmed 1080p30 proxy and retains original bytes and lineage', async () => {
  const f = await fixture(); const receipt = await preparePersonalVisual(f.input);
  expect(receipt.frame_count).toBe(15); expect(receipt.audio).toBe(false);
  expect(receipt.source).toMatchObject({ sha256: f.input.expected_sha256, start_seconds: 0.5 });
  expect(await readFile(f.source)).toEqual(f.bytes);
  expect(await readFile(join(f.input.attempt_root, 'original.mp4'))).toEqual(f.bytes);
  await expect(preparePersonalVisual(f.input)).rejects.toThrow(/EEXIST/);
}, 30000);
it('refuses short video instead of looping it and refuses changed source bytes', async () => {
  const f = await fixture();
  await expect(preparePersonalVisual({ ...f.input, frame_count: 45 })).rejects.toThrow('VISUAL_SOURCE_TOO_SHORT');
  await expect(access(join(f.input.attempt_root, 'receipt.json'))).rejects.toThrow();
  await expect(preparePersonalVisual({ ...f.input, attempt_root: join(f.root, 'changed'), expected_sha256: '0'.repeat(64) }))
    .rejects.toThrow('VISUAL_SOURCE_DIGEST_MISMATCH');
});
it('cancellation creates no successful receipt or new output directory', async () => {
  const f = await fixture(), abort = new AbortController(); abort.abort();
  await expect(preparePersonalVisual({ ...f.input, signal: abort.signal })).rejects.toThrow();
  await expect(access(f.input.attempt_root)).rejects.toThrow();
});
