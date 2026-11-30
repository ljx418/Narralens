import {downloadWithLocalCurl} from './personal-curl-download.js';
import { mkdir, open, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';

/** The initial no-key source providers. Search/selection stays with the driving
 * Agent. This port retrieves the selected file; it cannot grant its license. */
const HOSTS = new Set(['svs.gsfc.nasa.gov', 'images-assets.nasa.gov', 'upload.wikimedia.org']);
function sourceUrl(value: string, page = false): URL {
  const url = new URL(value);
  const allowed = page ? new Set([...HOSTS, 'www.nasa.gov', 'commons.wikimedia.org']) : HOSTS;
  if (url.protocol !== 'https:' || !allowed.has(url.hostname) || url.username || url.password
    || url.hash || (url.port && url.port !== '443')) throw new Error('UNSUPPORTED_MEDIA_SOURCE');
  return url;
}

/** New immutable candidate per attempt. No paid API, browser, shell, source write,
 * silent retries, automatic rights clearance or use of downloaded media by AI. */
export async function downloadPersonalMedia(input: {
  url: string; source_page: string; credit: string; rights_evidence_ref: string;
  extension: 'mp4' | 'webm' | 'png' | 'jpg'; attempt_root: string; signal?: AbortSignal;
}, fetcher?: typeof fetch) {
  const url = sourceUrl(input.url), page = sourceUrl(input.source_page, true);
  if (!input.credit.trim() || !input.rights_evidence_ref.trim()
    || !['mp4', 'webm', 'png', 'jpg'].includes(input.extension)) throw new Error('MISSING_MEDIA_PROVENANCE');
  input.signal?.throwIfAborted();
  const root = resolve(input.attempt_root);
  await mkdir(root, { mode: 0o700 });
  const request = { url: url.href, source_page: page.href, credit: input.credit, rights_evidence_ref: input.rights_evidence_ref };
  await writeFile(join(root, 'request.json'), JSON.stringify(request, null, 2) + '\n', { flag: 'wx' });
  const signal = input.signal ? AbortSignal.any([input.signal, AbortSignal.timeout(180_000)]) : AbortSignal.timeout(180_000);
  if(fetcher===undefined&&process.platform==='linux'){
    const max=512*1024**2,output=join(root,'source.'+input.extension),file=await open(output,'wx+',0o600);
    let transport:Awaited<ReturnType<typeof downloadWithLocalCurl>>,sha256:string;
    try{
      transport=await downloadWithLocalCurl(url,file,signal,max);
      const digest=createHash('sha256'),chunk=Buffer.alloc(64*1024);let offset=0;
      while(offset<transport.bytes){signal.throwIfAborted();const {bytesRead}=await file.read(chunk,0,Math.min(chunk.length,transport.bytes-offset),offset);if(!bytesRead)throw Error('MEDIA_DOWNLOAD_SIZE_MISMATCH');digest.update(chunk.subarray(0,bytesRead));offset+=bytesRead;}
      if((await file.stat()).size!==transport.bytes)throw Error('MEDIA_DOWNLOAD_SIZE_MISMATCH');
      sha256=digest.digest('hex');
    }finally{await file.close();}
    signal.throwIfAborted();
    const receipt={format:'narralens.personal-download@1',...request,output_path:output,sha256,bytes:transport.bytes,content_type:transport.contentType,
      transport:'local-curl-https',state:'candidate_requires_probe_and_registration',license_clearance:'NOT_GRANTED_BY_DOWNLOAD',human_review:'NOT_RUN'};
    await writeFile(join(root,'receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});return receipt;
  }
  const response = await (fetcher??fetch)(url, { redirect: 'error', signal });
  if (!response.ok || !response.body) throw new Error('MEDIA_DOWNLOAD_FAILED');
  // Never treat a successful HTML error page as usable media. Actual codec probing
  // and rights registration remain the existing importer’s responsibility.
  const contentType = response.headers.get('content-type')?.split(';')[0]?.toLowerCase();
  if (!contentType || !(contentType.startsWith('video/') || contentType.startsWith('image/') || contentType === 'application/octet-stream')) {
    await response.body.cancel(); throw new Error('MEDIA_DOWNLOAD_NOT_BINARY');
  }
  const max = 512 * 1024 ** 2;
  if (Number(response.headers.get('content-length') ?? 0) > max) {
    await response.body.cancel(); throw new Error('MEDIA_DOWNLOAD_TOO_LARGE');
  }
  const output = join(root, 'source.' + input.extension), digest = createHash('sha256'); let bytes = 0;
  const file = await open(output, 'wx', 0o600);
  const reader = response.body.getReader();
  try {
    while (true) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      signal.throwIfAborted(); bytes += chunk.byteLength;
      if (bytes > max) throw new Error('MEDIA_DOWNLOAD_TOO_LARGE');
      digest.update(chunk); await file.writeFile(chunk);
    }
    if (!bytes) throw new Error('MEDIA_DOWNLOAD_EMPTY');
    await file.sync();
  } finally {
    try { await reader.cancel(); } finally { reader.releaseLock(); await file.close(); }
  }
  signal.throwIfAborted();
  const receipt = { format: 'narralens.personal-download@1', ...request, output_path: output,
    sha256: digest.digest('hex'), bytes, content_type: contentType, state: 'candidate_requires_probe_and_registration',
    license_clearance: 'NOT_GRANTED_BY_DOWNLOAD', human_review: 'NOT_RUN' };
  await writeFile(join(root, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  return receipt;
}
