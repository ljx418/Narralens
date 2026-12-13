import { describe, expect, it } from 'vitest';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import zlib from 'node:zlib';
import {
  GATEWAY_UI_ALIASES,
  OpenFilmStudioGateway,
  loadGatewayUiRegistry,
  type StudioHostService,
} from '../../../src/host/m5/openfilm-studio-gateway.js';
import type {
  NativeStudioGrant,
  NativeStudioUiGrantV1,
  NativeStudioUiInvokeInput,
} from '../../../src/host/m5/controlled-studio-access.js';
import { openCoverCandidateMedia } from '../../../src/host/media/project-cover-candidate-read.js';

/**
 * NL-010 封面候选字节面在**既有 review-media alias** 上的传输事实。
 *
 * 本文件只写测试，不启动浏览器、不渲染、不碰真实工程：
 *
 * - 传输层是**真实的 Gateway**（`OpenFilmStudioGateway`）与**真实的受控访问层**；
 * - 字节是**真实的 PNG**（临时目录里真实写出的文件），由**生产的** Host 侧开启器
 *   `openCoverCandidateMedia` 打开 —— 安全打开、重算摘要、有界交付；
 * - delegate 是**夹具**：它只决定「哪个命名空间、哪个文件」，事实的核验是生产代码的。
 *
 * 被证明的四件事：
 *   1. `cover_ref_*` 是既有 alias 上的第四种命名空间：**没有第三条路由**；
 *   2. alias 按对象自己的摘要给出 ETag，按对象自己的类型给出 content-type；
 *   3. 单次读的上限（一兆字节）由传输层执行，越界的 Range 是 416；
 *   4. 一个 cover 命名空间里不存在的引用**不落到预览分支**，答案被折叠成 503。
 */

const PNG_SHA = 'e'.repeat(64);

/** A real PNG: the bytes on disk are a real image of the given size. */
function pngBytes(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body), 0);
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // truecolour
  const stride = width * 3 + 1;
  // Random pixels: the image does not compress, so the PNG is really larger than one
  // mebibyte and the bounded reads of the transport are really exercised.
  const raw = randomBytes(stride * height);
  for (let y = 0; y < height; y += 1) raw[y * stride] = 0; // the filter of every scanline
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

interface Recorder {
  readonly calls: NativeStudioUiInvokeInput[];
  readonly opens: string[];
  readonly coverOpens: string[];
  readonly previewOpens: string[];
  readonly reads: number[];
  closes: number;
}

interface Harness {
  readonly origin: string;
  readonly recorder: Recorder;
  readonly exchange: (grant: NativeStudioGrant) => Promise<{
    readonly csrf: string;
    readonly nativeCookie: string;
    readonly uiCookie: string | null;
    readonly ui: { readonly format: string; readonly csrf: string; readonly expires_at: number } | null;
  }>;
  readonly close: () => Promise<void>;
}

function readSetCookies(response: Response): string[] {
  const withGetter = response.headers as unknown as { getSetCookie?: () => string[] };
  if (typeof withGetter.getSetCookie === 'function') return withGetter.getSetCookie();
  const raw = response.headers.get('set-cookie');
  return raw === null ? [] : [raw];
}

async function harness(): Promise<Harness> {
  const recorder: Recorder = { calls: [], opens: [], coverOpens: [], previewOpens: [], reads: [], closes: 0 };
  const services: StudioHostService = {
    call: async () => ({ status: 503, body: { code: 'CAPABILITY_UNAVAILABLE' } }),
    nativeWrite: async () => ({ status: 503, body: { code: 'CAPABILITY_UNAVAILABLE' } }),
  };
  const studio = {
    origin: 'http://127.0.0.1:9',
    filmOrigin: 'http://127.0.0.1:9',
    port: 9,
    key: 'fixture-key',
    close: async () => undefined,
    isAlive: () => true,
  };
  // The REAL frozen registry: the Gateway consults the very file MAIN froze.
  const uiRegistry = await loadGatewayUiRegistry();
  const gateway = new OpenFilmStudioGateway({ studio, controlled: true, services, uiRegistry });
  const origin = await gateway.start();
  const exchange = async (grant: NativeStudioGrant) => {
    const issued = gateway.issueNativeEntry(grant);
    const ticket = new URL(issued.url).hash.slice('#native_ticket='.length);
    const response = await fetch(`${origin}/narralens/session/exchange`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket }),
    });
    expect(response.status).toBe(200);
    const body = await response.json() as {
      csrf: string;
      ui?: { format: string; csrf: string; expires_at: number };
    };
    const cookies = readSetCookies(response);
    const native = cookies.find((value) => /^narralens_native_[0-9a-f]+=/.test(value));
    const uiCookie = cookies.find((value) => /^narralens_ui_[0-9a-f]+=/.test(value));
    expect(native).toBeDefined();
    return {
      csrf: body.csrf,
      nativeCookie: native!.split(';')[0]!,
      uiCookie: uiCookie === undefined ? null : uiCookie.split(';')[0]!,
      ui: body.ui ?? null,
    };
  };
  return {
    origin,
    recorder,
    exchange,
    close: async () => { await gateway.close(); expect(gateway.isListening).toBe(false); },
  };
}

/**
 * The fixture UI delegate.
 *
 * It decides the NAMESPACE and the FILE and nothing else: the bytes are opened by the
 * production `openCoverCandidateMedia`, which is what proves them.
 */
function coverDelegate(
  recorder: Recorder,
  files: ReadonlyMap<string, { readonly path: string; readonly sha256: string; readonly bytes: number }>,
  root: string,
): NativeStudioUiGrantV1 {
  return {
    project_id: 'project_ui',
    owner_session_ref: 'owner_ui',
    instance_generation: 1,
    expires_at: Date.now() + 3_600_000,
    isCurrent: () => true,
    invoke: async (input: NativeStudioUiInvokeInput) => {
      recorder.calls.push(input);
      return { status: 200, body: { ok: true, surface: input.surface, operation: input.operation } };
    },
    openReviewMedia: async ({ ref }: { readonly ref: string }) => {
      recorder.opens.push(ref);
      if (!ref.startsWith('cover_ref_')) {
        recorder.previewOpens.push(ref);
        throw new Error('This fixture serves the cover namespace only');
      }
      recorder.coverOpens.push(ref);
      const entry = files.get(ref);
      if (entry === undefined) throw new Error('No such cover candidate');
      const media = await openCoverCandidateMedia({
        private_candidate_root: root,
        relative_path: entry.path,
        expected_sha256: entry.sha256,
        expected_bytes: entry.bytes,
      });
      return {
        content_type: media.content_type,
        bytes: media.bytes,
        sha256: media.sha256,
        etag: media.etag,
        read: async (window: { readonly offset: number; readonly length: number }) => {
          recorder.reads.push(window.length);
          return media.read(window);
        },
        close: async () => { recorder.closes += 1; await media.close(); },
      };
    },
  };
}

function grantFor(h: Harness, ui: NativeStudioUiGrantV1): NativeStudioGrant {
  return {
    project_id: 'project_ui',
    native_project_id: 'native_ui',
    owner_session_ref: 'owner_ui',
    instance_generation: 1,
    revision: 1,
    snapshot_id: 'a'.repeat(64),
    source_digest: 'b'.repeat(64),
    isCurrent: () => true,
    readWorkbench: async () => { throw new Error('Not part of this transport test'); },
    ui,
  };
}

/** The temp root with the real PNG files and the references that name them. */
async function coverFiles(): Promise<{
  readonly root: string;
  readonly files: Map<string, { readonly path: string; readonly sha256: string; readonly bytes: number }>;
  readonly refs: { readonly small: string; readonly large: string };
  readonly digests: { readonly small: string; readonly large: string };
  readonly cleanup: () => Promise<void>;
}> {
  const root = await mkdtemp(join(tmpdir(), 'cover-candidate-media-'));
  const small = pngBytes(8, 4);
  const large = pngBytes(768, 768);
  // The names are RELATIVE to the private root: the production open walks the chain
  // from the root down to the file, so it never takes an absolute path.
  await writeFile(join(root, 'cover-small.png'), small, { mode: 0o600 });
  await writeFile(join(root, 'cover-large.png'), large, { mode: 0o600 });
  const smallSha = createHash('sha256').update(small).digest('hex');
  const largeSha = createHash('sha256').update(large).digest('hex');
  const files = new Map<string, { path: string; sha256: string; bytes: number }>([
    ['cover_ref_' + '1'.repeat(32), { path: 'cover-small.png', sha256: smallSha, bytes: small.length }],
    ['cover_ref_' + '2'.repeat(32), { path: 'cover-large.png', sha256: largeSha, bytes: large.length }],
  ]);
  return {
    root,
    files,
    refs: { small: 'cover_ref_' + '1'.repeat(32), large: 'cover_ref_' + '2'.repeat(32) },
    digests: { small: smallSha, large: largeSha },
    cleanup: async () => { await rm(root, { recursive: true, force: true }); },
  };
}

describe('the cover candidate namespace on the existing review-media alias', () => {
  it('adds no third route: the cover candidates are a namespace of the same alias', () => {
    expect(GATEWAY_UI_ALIASES.map((alias) => `${alias.method} ${alias.path}`)).toEqual([
      'POST /narralens/api/ui/call',
      'GET /narralens/api/ui/review-media/:ref',
    ]);
  });

  it('serves the named PNG with its own ETag and its own type', async () => {
    const h = await harness();
    const cover = await coverFiles();
    try {
      const session = await h.exchange(grantFor(h, coverDelegate(h.recorder, cover.files, cover.root)));
      const response = await fetch(`${h.origin}/narralens/api/ui/review-media/${cover.refs.small}`, {
        headers: {
          Origin: h.origin,
          Cookie: session.uiCookie!,
          'X-Narralens-Workbench-CSRF': session.ui!.csrf,
        },
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('image/png');
      expect(response.headers.get('etag')).toBe(`"${cover.digests.small}"`);
      expect(response.headers.get('content-length')).toBe(String(cover.files.get(cover.refs.small)!.bytes));
      const body = Buffer.from(await response.arrayBuffer());
      expect(createHash('sha256').update(body).digest('hex')).toBe(cover.digests.small);
      // The bytes are a real PNG.
      expect(body.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      // The reference went to the cover branch, not to the preview branch.
      expect(h.recorder.coverOpens).toEqual([cover.refs.small]);
      expect(h.recorder.previewOpens).toEqual([]);
      expect(h.recorder.closes).toBe(1);
    } finally {
      await h.close();
      await cover.cleanup();
    }
  });

  it('reads a big PNG in bounded reads and answers a range it cannot satisfy with 416', async () => {
    const h = await harness();
    const cover = await coverFiles();
    try {
      const session = await h.exchange(grantFor(h, coverDelegate(h.recorder, cover.files, cover.root)));
      const size = cover.files.get(cover.refs.large)!.bytes;
      expect(size).toBeGreaterThan(1024 * 1024);
      // A range that really is larger than one read, and inside the medium.
      const end = Math.min(size - 1, 1_500_000);
      const response = await fetch(`${h.origin}/narralens/api/ui/review-media/${cover.refs.large}`, {
        headers: {
          Origin: h.origin,
          Cookie: session.uiCookie!,
          'X-Narralens-Workbench-CSRF': session.ui!.csrf,
          Range: `bytes=0-${end}`,
        },
      });
      expect(response.status).toBe(206);
      expect(response.headers.get('content-range')).toBe(`bytes 0-${end}/${size}`);
      expect(response.headers.get('content-length')).toBe(String(end + 1));
      const body = Buffer.from(await response.arrayBuffer());
      expect(body.length).toBe(end + 1);
      // The single read is bounded by one mebibyte, so a bigger range is read in pieces.
      expect(h.recorder.reads.length).toBeGreaterThanOrEqual(2);
      expect(h.recorder.reads.every((length) => length <= 1024 * 1024)).toBe(true);
      expect(h.recorder.reads.reduce((sum, length) => sum + length, 0)).toBe(end + 1);
      // A range beyond the medium is refused by the transport itself.
      const beyond = await fetch(`${h.origin}/narralens/api/ui/review-media/${cover.refs.large}`, {
        headers: {
          Origin: h.origin,
          Cookie: session.uiCookie!,
          'X-Narralens-Workbench-CSRF': session.ui!.csrf,
          Range: `bytes=${size + 1000}-`,
        },
      });
      expect(beyond.status).toBe(416);
    } finally {
      await h.close();
      await cover.cleanup();
    }
  });

  it('refuses a cover reference that names nothing, and does not fall into the preview branch', async () => {
    const h = await harness();
    const cover = await coverFiles();
    try {
      const session = await h.exchange(grantFor(h, coverDelegate(h.recorder, cover.files, cover.root)));
      const response = await fetch(`${h.origin}/narralens/api/ui/review-media/cover_ref_${'0'.repeat(32)}`, {
        headers: {
          Origin: h.origin,
          Cookie: session.uiCookie!,
          'X-Narralens-Workbench-CSRF': session.ui!.csrf,
        },
      });
      // The Host's own code is folded on this alias: the answer is 503, never a byte.
      expect(response.status).toBe(503);
      expect(h.recorder.coverOpens).toEqual([`cover_ref_${'0'.repeat(32)}`]);
      expect(h.recorder.previewOpens).toEqual([]);
    } finally {
      await h.close();
      await cover.cleanup();
    }
  });
});
