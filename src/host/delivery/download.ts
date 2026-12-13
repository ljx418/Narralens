import { constants } from "node:fs";
import { createReadStream, type ReadStream } from "node:fs";
import { open, type FileHandle } from "node:fs/promises";
import { createHash } from "node:crypto";
import { canonicalDigest } from "../creative/digest.js";
import type { PackageReceipt, PublishedPackageStore } from "./published-package-store.js";

/**
 * The download of a published delivery.
 *
 * The rules are the ones the contract states, and each of them exists because of
 * something that goes wrong without it:
 *
 * - **No redirect.** The bytes are served from the published package. There is no
 *   second location to be redirected to, so there is nothing to leak.
 * - **A controlled reference.** The download token names a package; it is not a path,
 *   and it is checked against the published packages and against the project that owns
 *   them before a byte is read.
 * - **The real digest as the ETag.** The ETag is the SHA-256 of the bytes that are
 *   about to be served, not a counter and not a timestamp — and the bytes that are
 *   served are the bytes that were hashed, through the same open file, so a file that
 *   was changed in place fails instead of being served under a digest that no longer
 *   describes it.
 * - **One range.** A single range is answered with 206 and the exact bytes; an
 *   unsatisfiable one with 416 and the size of the file. Several ranges at once are
 *   refused rather than answered with a multipart body, because a multipart body is a
 *   different document and would need a different ETag.
 */

/** The request half. */
export interface DownloadRequest {
  readonly project_id: string;
  /** The job the delivery belongs to. The record that authorises the bytes is MAIN's. */
  readonly job_id: string;
  readonly download_ref: string;
  /** The raw `Range` header, if the caller sent one. */
  readonly range_header: string | undefined;
}

/** The response half. */
export interface DownloadResponse {
  readonly status: 200 | 206 | 416;
  readonly headers: Readonly<Record<string, string>>;
  /** The stream of the bytes. Null for a 416, which has no body. */
  readonly body: ReadStream | null;
  /** How many bytes are about to be sent. */
  readonly bytes: number;
  /** How many bytes the file has. */
  readonly total_bytes: number;
  /** The digest of the whole file. */
  readonly sha256: string;
  /**
   * Close what the response holds open.
   *
   * The file is served from a descriptor that was opened here, so somebody has to close
   * it. The route calls this when it has finished writing the response.
   */
  readonly close: () => Promise<void>;
}

/** A parsed range. */
export interface ByteRange {
  readonly start: number;
  readonly end: number;
}

/**
 * Parse a single byte range.
 *
 * `null` means the header was not a range this Host answers; `undefined` means it was
 * a range that cannot be satisfied.
 */
export function parseByteRange(header: string | undefined, totalBytes: number): ByteRange | null | undefined {
  if (header === undefined) return null;
  const match = /^bytes=(\d*)-(\d*)$/u.exec(header.trim());
  if (match === null) return undefined;
  const [, rawStart, rawEnd] = match;
  if ((rawStart ?? "") === "" && (rawEnd ?? "") === "") return undefined;
  if ((rawStart ?? "") === "") {
    // The last N bytes.
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return undefined;
    if (totalBytes === 0) return undefined;
    const start = Math.max(0, totalBytes - suffix);
    return { start, end: totalBytes - 1 };
  }
  const start = Number(rawStart);
  const end = rawEnd === "" || rawEnd === undefined ? totalBytes - 1 : Number(rawEnd);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return undefined;
  if (start < 0 || start >= totalBytes) return undefined;
  if (end < start) return undefined;
  return { start, end: Math.min(end, totalBytes - 1) };
}

/**
 * The digest of what an open file holds, read through that same file.
 *
 * The reads are positional: the descriptor's own position is left at the beginning, so
 * the stream that follows reads the file from the start rather than from wherever the
 * hashing left off.
 */
async function digestOf(handle: FileHandle): Promise<string | null> {
  const hash = createHash("sha256");
  const buffer = Buffer.alloc(64 * 1024);
  let offset = 0;
  try {
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.byteLength, offset);
      if (bytesRead === 0) break;
      hash.update(buffer.subarray(0, bytesRead));
      offset += bytesRead;
    }
  } catch {
    return null;
  }
  return hash.digest("hex");
}

/**
 * A stream that closes the descriptor when it ends.
 *
 * The stream does not own the descriptor — the response does — so the stream's end is
 * what tells the response that nobody is going to read the rest.
 */
function guardedStream(stream: ReadStream, close: () => Promise<void>): ReadStream {
  stream.once("close", () => { void close(); });
  stream.once("error", () => { void close(); });
  return stream;
}

/**
 * Open the download of a published delivery.
 *
 * `null` means there is nothing to serve: either the token names nothing, or it names
 * something that belongs to another project, or the package does not match its receipt.
 * The caller turns that into a 404 — the distinction between "does not exist" and
 * "belongs to somebody else" is not something a download route should publish.
 */
export async function openDeliveryDownload(
  store: PublishedPackageStore,
  request: DownloadRequest,
): Promise<DownloadResponse | null> {
  const resolved = await store.resolveDownloadRef(request.download_ref, request.project_id);
  if (resolved === null) return null;

  const receipt = resolved.receipt;
  const mediaEntry = receipt.files.find((file) => file.id === receipt.manifest.media_ref.id);
  if (mediaEntry === undefined) return null;

  // Every other file of the package is checked against the receipt before the media is
  // opened; the media itself is checked through the descriptor it is served from.
  const verified = await store.verifyPackage(resolved.package_id, { except_ref_id: mediaEntry.id });
  if (verified === null) return null;

  const media = await store.resolvePackageFile(resolved.package_id, mediaEntry.id);
  if (media === null) return null;

  let handle: FileHandle;
  try {
    // `O_NOFOLLOW`: the file has to be the file the receipt names. A link is refused
    // rather than followed.
    handle = await open(media.path, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return null;
  }

  // The descriptor is closed when the response is closed, and also when the stream
  // ends or fails: a caller that abandons the body must not leak a descriptor, and a
  // caller that never calls `close` must not either.
  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    await handle.close().catch(() => undefined);
  };

  try {
    const info = await handle.stat();
    if (!info.isFile()) { await close(); return null; }
    if (info.size !== mediaEntry.bytes) { await close(); return null; }

    const digest = await digestOf(handle);
    if (digest === null || digest !== mediaEntry.sha256) {
      // The bytes on disk are not the bytes the receipt names. A file that was changed
      // in place fails here, even when its size did not change.
      await close();
      return null;
    }

    const sha256 = mediaEntry.sha256;
    const range = parseByteRange(request.range_header, info.size);
    const baseHeaders: Record<string, string> = {
      "content-type": "video/mp4",
      "accept-ranges": "bytes",
      "etag": `"${sha256}"`,
      "cache-control": "private, max-age=3600, immutable",
      "x-content-type-options": "nosniff",
    };

    if (range === undefined) {
      await close();
      return {
        status: 416,
        headers: { ...baseHeaders, "content-range": `bytes */${info.size}`, "content-length": "0" },
        body: null,
        bytes: 0,
        total_bytes: info.size,
        sha256,
        close: async () => undefined,
      };
    }

    if (range === null) {
      return {
        status: 200,
        headers: { ...baseHeaders, "content-length": String(info.size) },
        // The path is ignored when a descriptor is given; the descriptor is the file
        // that was opened with O_NOFOLLOW and hashed. The read starts at the beginning:
        // the hashing above used positional reads and left the descriptor where it
        // was.
        body: guardedStream(createReadStream(media.path, { fd: handle.fd, start: 0, autoClose: false }), close),
        bytes: info.size,
        total_bytes: info.size,
        sha256,
        close,
      };
    }

    const length = range.end - range.start + 1;
    return {
      status: 206,
      headers: {
        ...baseHeaders,
        "content-length": String(length),
        "content-range": `bytes ${range.start}-${range.end}/${info.size}`,
      },
      body: guardedStream(createReadStream(media.path, { fd: handle.fd, start: range.start, end: range.end, autoClose: false }), close),
      bytes: length,
      total_bytes: info.size,
      sha256,
      close,
    };
  } catch {
    await close();
    return null;
  }
}

/** The verified handle of ONE file of a published package.
 *
 * It is a handle, not a path and not a URL: the bytes come from the descriptor that
 * was opened and hashed here, and `close` releases it. */
export interface VerifiedPackageFile {
 readonly content_type:string;
 readonly bytes:number;
 readonly sha256:string;
 /** The quoted sha256, as the media alias answers it. */
 readonly etag:string;
 readonly close:()=>Promise<void>;
 readonly read:(range:{readonly offset:number;readonly length:number})=>Promise<Uint8Array>;
}

/** The largest single read a verified handle serves. */
const MAX_MEDIA_READ_BYTES=1024*1024;

/** Every file id the manifest of a package references. A file that the manifest does
 * not name is not part of this delivery, whatever the receipt's file list says. */
function manifestReferenceIds(manifest:PackageReceipt['manifest']):Set<string>{
 return new Set<string>([manifest.media_ref.id,manifest.ffprobe_ref.id,manifest.full_decode_ref.id,...manifest.supplement_refs.map(ref=>ref.id)]);
}

/**
 * The identity of one file, as the first authorisation proved it.
 *
 * A package is read more than once before a byte is served: the reader that
 * authorised it verifies the whole package, and then the file's own path is resolved
 * for the open. A receipt that changed between those reads is a receipt this read
 * never saw, and a file that is self-consistent under it is not the file the caller
 * was authorised for.
 *
 * The anchor is what the first authorisation proved: which package, which manifest,
 * which object, which file, which digest and which length. A later read that does not
 * agree with it closes the handle instead of serving the bytes.
 *
 * The object is part of it because the object is where the bytes live. A receipt that
 * names another object names another set of files, and a file that is self-consistent
 * under another object is not the file that was authorised — even when the bytes
 * happen to be the same ones.
 */
export interface PackageFileAnchor {
  /** The immutable package the first authorisation resolved. */
  readonly package_id: string;
  /** The digest of the manifest that was authorised. */
  readonly manifest_digest: string;
  /** The id of the file inside the manifest. */
  readonly ref_id: string;
  /** The digest the receipt named for that file. */
  readonly sha256: string;
  /** The length the receipt named for that file. */
  readonly bytes: number;
  /** The object the receipt named. The file is opened inside this object and nowhere else. */
  readonly object_id: string;
  /** The name the file has inside that object. */
  readonly file: string;
}

/**
 * Open ONE verified file of a published package.
 *
 * This is the shared part of the delivery reader: the film and the files that travel
 * with it are opened the same way, and neither of them gets a second store.
 *
 * The order is the order of the trust:
 *
 * - When an anchor is given, the authorisation is the authority: the file is the file
 *   of the object the authorisation named, and the receipt that is read again has to
 *   agree with the anchor in every particular that names the bytes — the same package,
 *   the same object, the same manifest, the same file, the same digest and the same
 *   length. The path is *not* resolved from that read: it is resolved inside the
 *   authorised object, so the descriptor can only come from there. The package is not
 *   hashed a second time either — the reader that authorised it has already verified
 *   it, and the file that is about to be served is hashed through the descriptor it is
 *   served from.
 * - Without an anchor the package is verified as a whole first. Every file is hashed
 *   against its receipt and every reference of the manifest has to name a file that is
 *   there.
 * - The requested file has to be one the manifest references. A file id that the
 *   manifest does not name is refused, whatever the receipt's file list contains.
 * - The file is then opened through its own descriptor, which is hashed through that
 *   same descriptor: the bytes that are served are the bytes that were hashed.
 * - The descriptor's identity is re-read around every read. A file that was changed in
 *   place after it was opened fails instead of being served under a digest that no
 *   longer describes it.
 *
 * `null` means there is nothing to serve. The caller turns that into a refusal; the
 * reason is not published.
 */
export async function openVerifiedPackageFile(store:PublishedPackageStore,packageId:string,refId:string,contentType:string,anchor?:PackageFileAnchor):Promise<VerifiedPackageFile|null>{
 if(anchor!==undefined)return await openAnchoredPackageFile(store,packageId,refId,contentType,anchor);
 let verified;try{verified=await store.verifyPackage(packageId);}catch{return null;}if(!verified)return null;
 if(!manifestReferenceIds(verified.manifest).has(refId))return null;
 const entry=verified.files.find(f=>f.id===refId);if(!entry)return null;
 const file=await store.resolvePackageFile(packageId,refId);if(!file)return null;
 // The path comes from a receipt that was read again. It has to name the very file
 // the verification above proved, or it is not the file this caller was authorised for.
 if(file.entry.file!==entry.file||file.entry.sha256!==entry.sha256||file.entry.bytes!==entry.bytes)return null;
 return await openVerifiedFile(file.path,contentType,entry.bytes,entry.sha256);
}

/**
 * Open one file of a package under the identity an authorisation proved.
 *
 * The receipt is read once more and it has to agree with the anchor in every
 * particular that names the bytes. The path is not resolved from that read: it is
 * resolved inside the object the authorisation named, so the descriptor can only come
 * from the object that was authorised. The whole package is not hashed again — the
 * reader that authorised it has already verified it — and the file that is served is
 * hashed through the descriptor it is served from.
 */
async function openAnchoredPackageFile(store:PublishedPackageStore,packageId:string,refId:string,contentType:string,anchor:PackageFileAnchor):Promise<VerifiedPackageFile|null>{
 if(anchor.package_id!==packageId||anchor.ref_id!==refId)return null;
 const receipt=await store.readReceipt(packageId);if(receipt===null)return null;
 // The object is what tells two receipts of the same package apart. A receipt that
 // names another object names another set of files, and those files are not the ones
 // this authorisation saw.
 if(receipt.object_id!==anchor.object_id)return null;
 if(canonicalDigest(receipt.manifest)!==anchor.manifest_digest)return null;
 if(!manifestReferenceIds(receipt.manifest).has(refId))return null;
 const entry=receipt.files.find(f=>f.id===refId);if(!entry)return null;
 if(entry.file!==anchor.file||entry.sha256!==anchor.sha256||entry.bytes!==anchor.bytes)return null;
 const located=store.resolveObjectFile(anchor.object_id,anchor.file);if(located===null)return null;
 return await openVerifiedFile(located.path,contentType,anchor.bytes,anchor.sha256);
}

/**
 * Open a file through its own descriptor, and hash it through that descriptor.
 *
 * The bytes that are served are the bytes that were hashed, and the descriptor's
 * identity is re-read around every read: a file that was changed in place after it
 * was opened fails instead of being served under a digest that no longer describes it.
 */
async function openVerifiedFile(path:string,contentType:string,bytes:number,sha256:string):Promise<VerifiedPackageFile|null>{
 let handle:FileHandle;try{handle=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);}catch{return null;}
 let closed=false;const close=async()=>{if(!closed){closed=true;await handle.close().catch(()=>undefined);}};
 try{
  const before=await handle.stat({bigint:true});
  const fingerprint=(s:typeof before)=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].join(':');
  const identity=fingerprint(before);
  if(!before.isFile()||before.size!==BigInt(bytes)||await digestOf(handle)!==sha256||fingerprint(await handle.stat({bigint:true}))!==identity){await close();return null;}
  return {content_type:contentType,bytes,sha256,etag:`"${sha256}"`,close,
   read:async(range:{offset:number;length:number})=>{
    if(closed||!Number.isSafeInteger(range.offset)||!Number.isSafeInteger(range.length)||range.offset<0||range.length<1||range.length>MAX_MEDIA_READ_BYTES||range.offset+range.length>bytes)throw Error('INVALID_MEDIA_RANGE');
    if(fingerprint(await handle.stat({bigint:true}))!==identity)throw Error('DELIVERY_BYTES_CHANGED');
    const chunk=Buffer.alloc(range.length);let done=0;
    while(done<chunk.length){const r=await handle.read(chunk,done,chunk.length-done,range.offset+done);if(!r.bytesRead)throw Error('DELIVERY_BYTES_CHANGED');done+=r.bytesRead;}
    if(fingerprint(await handle.stat({bigint:true}))!==identity)throw Error('DELIVERY_BYTES_CHANGED');return new Uint8Array(chunk);
   }};
 }catch(error){await close();throw error;}
}

/** Same verified package bytes through the existing scoped Gateway media reader.
 * Positional reads retain the hashed descriptor; no path crosses the delegate. */
export async function openDeliveryMedia(store:PublishedPackageStore,projectId:string,ref:string){
 const resolved=await store.resolveDownloadRef(ref,projectId);if(!resolved)return null;
 return await openVerifiedPackageFile(store,resolved.package_id,resolved.receipt.manifest.media_ref.id,'video/mp4');
}
