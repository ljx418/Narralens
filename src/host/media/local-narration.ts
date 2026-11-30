import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const exec = promisify(execFile);
const powershell = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
const script = fileURLToPath(new URL('./sapi-narration.ps1', import.meta.url));
const hash = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export function windowsSharedPath(path: string): string {
  const absolute = resolve(path);
  if (!absolute.startsWith('/mnt/c/') || /[\u0000-\u001f]/.test(absolute)) throw new Error('NARRATION_REQUIRES_WINDOWS_SHARED_C_PATH');
  return 'C:\\' + absolute.slice('/mnt/c/'.length).replaceAll('/', '\\');
}

/** One installed, free local voice. No credential, cloud call, cloning, model
 * download or speaker playback. The caller chooses a NEW attempt folder. */
export async function synthesizeLocalNarration(input: {
  text: string; attempt_root: string; signal?: AbortSignal;
}): Promise<{
  provider: 'windows-sapi'; voice: 'Microsoft Huihui Desktop'; output_path: string;
  text_sha256: string; sha256: string; bytes: number; duration_seconds: number;
  duration_frames: number; timing_basis: 'probed_audio_30fps';
}> {
  if (typeof input.text !== 'string' || !input.text.trim() || input.text.length > 6000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(input.text)) throw new Error('INVALID_NARRATION_TEXT');
  input.signal?.throwIfAborted();
  const root = resolve(input.attempt_root), output = join(root, 'narration.wav');
  const request = join(root, 'request.json');
  windowsSharedPath(root);
  // No recursive mkdir or replacement of an existing attempt: old speech stays.
  await mkdir(root, { mode: 0o700 });
  await writeFile(request, JSON.stringify({ format: 'narralens.sapi-request@1', text: input.text,
    voice: 'Microsoft Huihui Desktop', output_path: windowsSharedPath(output) }) + '\n', { flag: 'wx', mode: 0o600 });
  try {
    const result = await exec(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', windowsSharedPath(script), '-RequestPath', windowsSharedPath(request)],
      { signal: input.signal, timeout: 180_000, maxBuffer: 64 * 1024, windowsHide: true });
    const receipt = JSON.parse(result.stdout.trim());
    if (receipt.state !== 'succeeded' || receipt.audible !== false) throw new Error('NARRATION_PROVIDER_RESULT_INVALID');
    input.signal?.throwIfAborted();
    const probe = await exec('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', output],
      { signal: input.signal, timeout: 30_000, maxBuffer: 128 * 1024, windowsHide: true });
    const facts = JSON.parse(probe.stdout), audio = facts.streams?.find((s: { codec_type?: string }) => s.codec_type === 'audio');
    const duration = Number(audio?.duration ?? facts.format?.duration);
    if (!audio || !Number.isFinite(duration) || duration <= 0) throw new Error('NARRATION_AUDIO_INVALID');
    const bytes = await readFile(output);
    const observed = { provider: 'windows-sapi' as const, voice: 'Microsoft Huihui Desktop' as const,
      output_path: output, text_sha256: hash(input.text), sha256: hash(bytes), bytes: bytes.length,
      duration_seconds: duration, duration_frames: Math.round(duration * 30), timing_basis: 'probed_audio_30fps' as const };
    await writeFile(join(root, 'receipt.json'), JSON.stringify(observed, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    return observed;
  } catch (error) {
    // Retain partial WAV/request as a failed attempt; it is never a usable asset.
    await writeFile(join(root, 'failed.json'), JSON.stringify({ state: 'failed', text_sha256: hash(input.text),
      reason: error instanceof Error ? error.name : 'UNKNOWN', usable_asset: false }) + '\n', { flag: 'wx', mode: 0o600 });
    throw error;
  }
}
