import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { personalOutlineDigest, type PersonalOutline, type NarrationSegmentFact } from '../creative/personal-outline-plan.js';
import { synthesizeLocalNarration } from './local-narration.js';

const exec = promisify(execFile);
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');

/** A real, file-only local voice for the approved outline. It prepares assets;
 * it does not create a second project or write an author source/revision. */
export async function preparePersonalNarration(input: {
  outline: PersonalOutline; approved_outline_sha256: string; attempt_root: string; signal?: AbortSignal;
}) {
  const outline = structuredClone(input.outline);
  if (personalOutlineDigest(outline) !== input.approved_outline_sha256) throw new Error('OUTLINE_CONFIRMATION_CHANGED');
  input.signal?.throwIfAborted();
  const root = resolve(input.attempt_root);
  await mkdir(root, { mode: 0o700 });
  await writeFile(join(root, 'outline.json'), JSON.stringify(outline, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  const sources: Awaited<ReturnType<typeof synthesizeLocalNarration>>[] = [];
  const segments: NarrationSegmentFact[] = [];
  for (const section of outline.sections) {
    input.signal?.throwIfAborted();
    const result = await synthesizeLocalNarration({ text: section.narration, attempt_root: join(root, section.section_id), ...(input.signal ? { signal: input.signal } : {}) });
    // Round UP: any added silence is less than one frame; never trim speech
    // to a text-derived estimate or stretch its speed to fit a storyboard.
    const frames = Math.ceil(result.duration_seconds * 30);
    sources.push(result);
    segments.push({ section_id: section.section_id, text_sha256: result.text_sha256, duration_frames: frames });
  }
  const frames = segments.reduce((sum, s) => sum + s.duration_frames, 0);
  if (frames < 1800 || frames > 5400) throw new Error('PERSONAL_NARRATION_OUTSIDE_60_180_SECONDS');
  const output = join(root, 'narration.wav');
  const args = ['-nostdin', '-hide_banner', '-v', 'error', '-n'];
  for (const source of sources) args.push('-i', source.output_path);
  const filters = segments.map((s, i) => `[${i}:a:0]aresample=48000,apad=whole_len=${s.duration_frames * 1600},atrim=end_sample=${s.duration_frames * 1600}[seg${i}]`);
  filters.push(segments.map((_, i) => `[seg${i}]`).join('') + `concat=n=${segments.length}:v=0:a=1[out]`);
  args.push('-filter_complex', filters.join(';'), '-map', '[out]', '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', '-threads', '1', output);
  await writeFile(join(root, 'concat-command.json'), JSON.stringify({ executable: 'ffmpeg', argv: args }, null, 2) + '\n', { flag: 'wx' });
  await exec('ffmpeg', args, { signal: input.signal, timeout: 120_000, maxBuffer: 128 * 1024, windowsHide: true });
  const probe = await exec('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', output], { signal: input.signal, timeout: 30_000, maxBuffer: 128 * 1024 });
  const observed = JSON.parse(probe.stdout);
  const audio = observed.streams?.find((s: { codec_type?: string }) => s.codec_type === 'audio');
  const duration = Number(audio?.duration ?? observed.format?.duration);
  if (!audio || Number(audio.sample_rate) !== 48000 || !Number.isFinite(duration) || Math.abs(duration - frames / 30) > 1 / 48000) throw new Error('NARRATION_CONFORMED_DURATION_MISMATCH');
  input.signal?.throwIfAborted();
  const bytes = await readFile(output);
  const result = { format: 'narralens.personal-narration@1' as const,
    outline_sha256: input.approved_outline_sha256, provider: 'windows-sapi', voice: 'Microsoft Huihui Desktop',
    output_path: output, sha256: hash(bytes), bytes: bytes.length, frame_count: frames, fps: 30,
    segments, raw_segments: sources, timing_basis: 'measured_segment_audio_with_subframe_tail_padding', audible: false,
  };
  await writeFile(join(root, 'receipt.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  return result;
}
