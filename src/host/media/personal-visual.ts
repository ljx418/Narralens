import { constants, createReadStream } from 'node:fs';
import { copyFile, lstat, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
async function fileFacts(path: string, signal?: AbortSignal) {
  const digest = createHash('sha256'); let bytes = 0;
  for await (const chunk of createReadStream(path, { signal })) {
    bytes += chunk.length;
    if (bytes > 2 * 1024 ** 3) throw new Error('VISUAL_SOURCE_TOO_LARGE');
    digest.update(chunk);
  }
  return { sha256: digest.digest('hex'), bytes };
}

/** Host-side preparation for the existing video-only asset importer. It never
 * edits source, adopts a candidate, loops short video or invents source rights.
 * Each result keeps its original bytes and exact transformation as lineage. */
export async function preparePersonalVisual(input: {
  source_path: string; expected_sha256: string; kind: 'image' | 'video';
  frame_count: number; start_seconds?: number; attempt_root: string;
  provenance_ref: string; signal?: AbortSignal;
}) {
  const value = structuredClone({ ...input, signal: undefined });
  if (!/^[a-f0-9]{64}$/.test(value.expected_sha256) || !value.provenance_ref?.trim()
    || !['image', 'video'].includes(value.kind) || !Number.isSafeInteger(value.frame_count)
    || value.frame_count < 1 || value.frame_count > 5400
    || !Number.isFinite(value.start_seconds ?? 0) || (value.start_seconds ?? 0) < 0
    || (value.kind === 'image' && (value.start_seconds ?? 0) !== 0)) throw new Error('INVALID_VISUAL_PREPARATION');
  input.signal?.throwIfAborted();
  const original = resolve(value.source_path), root = resolve(value.attempt_root);
  const info = await lstat(original);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 2 * 1024 ** 3) throw new Error('VISUAL_SOURCE_UNAVAILABLE');
  // A fresh directory and EXCL snapshot preserve both failed attempts and old assets.
  // Work on the copied bytes, never on a source that may change during encoding.
  await mkdir(root, { mode: 0o700 });
  const extension = extname(original).toLowerCase();
  if (!/^\.[a-z0-9]{1,8}$/.test(extension)) throw new Error('INVALID_VISUAL_EXTENSION');
  const source = join(root, 'original' + extension);
  await copyFile(original, source, constants.COPYFILE_EXCL);
  const sourceFacts = await fileFacts(source, input.signal);
  if (sourceFacts.sha256 !== value.expected_sha256) throw new Error('VISUAL_SOURCE_DIGEST_MISMATCH');
  const probe = await exec('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', source],
    { signal: input.signal, timeout: 30_000, maxBuffer: 256 * 1024 });
  const observed = JSON.parse(probe.stdout), stream = observed.streams?.find((s: { codec_type?: string }) => s.codec_type === 'video');
  if (!stream) throw new Error('VISUAL_SOURCE_HAS_NO_VIDEO');
  const duration = Number(stream.duration ?? observed.format?.duration);
  if (value.kind === 'video' && (!Number.isFinite(duration)
    || duration + 0.000001 < (value.start_seconds ?? 0) + value.frame_count / 30)) throw new Error('VISUAL_SOURCE_TOO_SHORT');
  const output = join(root, 'visual.mp4');
  const argv = ['-nostdin', '-hide_banner', '-v', 'error', '-n', '-threads', '1'];
  if (value.kind === 'image') argv.push('-loop', '1', '-framerate', '30');
  else argv.push('-ss', String(value.start_seconds ?? 0));
  argv.push('-i', source, '-map', '0:v:0', '-an', '-sn', '-dn', '-vf',
    'fps=30,scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1',
    '-frames:v', String(value.frame_count), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20',
    '-pix_fmt', 'yuv420p', '-threads', '1', '-filter_threads', '1', '-movflags', '+faststart', output);
  await writeFile(join(root, 'command.json'), JSON.stringify({ executable: 'ffmpeg', argv }, null, 2) + '\n', { flag: 'wx' });
  await exec('ffmpeg', argv, { signal: input.signal, timeout: 300_000, maxBuffer: 128 * 1024, windowsHide: true });
  // Count decoded frames rather than trusting only container duration metadata.
  const final = await exec('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-of', 'json', output],
    { signal: input.signal, timeout: 180_000, maxBuffer: 256 * 1024 });
  const resultProbe = JSON.parse(final.stdout);
  const video = resultProbe.streams?.find((s: { codec_type?: string }) => s.codec_type === 'video');
  if (!video || Number(video.nb_read_frames) !== value.frame_count || video.width !== 1920 || video.height !== 1080
    || video.avg_frame_rate !== '30/1' || resultProbe.streams.length !== 1) throw new Error('VISUAL_OUTPUT_MISMATCH');
  input.signal?.throwIfAborted();
  const outputFacts = await fileFacts(output, input.signal);
  const receipt = { format: 'narralens.personal-visual@1', output_path: output, ...outputFacts,
    frame_count: value.frame_count, fps: 30, width: 1920, height: 1080, audio: false,
    source: { sha256: value.expected_sha256, bytes: sourceFacts.bytes, kind: value.kind,
      start_seconds: value.start_seconds ?? 0, provenance_ref: value.provenance_ref },
    transformation: value.kind === 'image' ? 'static_image_hold' : 'video_trim_and_conform',
    rights: 'inherit_source_requires_registry_attestation', probe: resultProbe };
  await writeFile(join(root, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  return receipt;
}
