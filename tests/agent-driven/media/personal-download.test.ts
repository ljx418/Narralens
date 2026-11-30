import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { downloadPersonalMedia } from '../../../src/host/media/personal-download.js';
const roots: string[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });
async function input() {
  const root = await mkdtemp(join(tmpdir(), 'narralens-download-')); roots.push(root);
  return { url: 'https://svs.gsfc.nasa.gov/selected.mp4', source_page: 'https://svs.gsfc.nasa.gov/30771/',
    credit: 'NASA Johnson', rights_evidence_ref: 'test-only-source-evidence', extension: 'mp4' as const, attempt_root: join(root, 'attempt') };
}
it('retains downloaded bytes and provenance without claiming license or registration', async () => {
  const f = await input(), data = Buffer.from('mock binary transport only'), fetcher = vi.fn(async () => new Response(data, { headers: { 'Content-Type': 'video/mp4' } }));
  const receipt = await downloadPersonalMedia(f, fetcher);
  expect(await readFile(receipt.output_path)).toEqual(data);
  expect(receipt.sha256).toBe(createHash('sha256').update(data).digest('hex'));
  expect(receipt.license_clearance).toBe('NOT_GRANTED_BY_DOWNLOAD');
  expect(fetcher.mock.calls[0]).toHaveLength(2);
  await expect(downloadPersonalMedia(f, fetcher)).rejects.toThrow(/EEXIST/);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('does not request loopback, unsupported hosts or URLs with credentials', async () => {
  const f = await input(), fetcher = vi.fn();
  for (const url of ['http://127.0.0.1/media.mp4', 'https://example.org/media.mp4', 'https://user@svs.gsfc.nasa.gov/media.mp4'])
    await expect(downloadPersonalMedia({ ...f, url }, fetcher)).rejects.toThrow('UNSUPPORTED_MEDIA_SOURCE');
  expect(fetcher).not.toHaveBeenCalled();
  await expect(access(f.attempt_root)).rejects.toThrow();
});
it('retains failed attempts without a usable receipt or blind retry', async () => {
  const f = await input(), fetcher = vi.fn(async () => new Response('error', { headers: { 'Content-Type': 'text/html' } }));
  await expect(downloadPersonalMedia(f, fetcher)).rejects.toThrow('MEDIA_DOWNLOAD_NOT_BINARY');
  await expect(access(join(f.attempt_root, 'request.json'))).resolves.toBeUndefined();
  await expect(access(join(f.attempt_root, 'receipt.json'))).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledTimes(1);
});
