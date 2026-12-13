/**
 * The one rounding from a measured audio length to whole frames.
 *
 * Narration registration measures a narration and rounds its length UP to the next whole
 * frame: the last partial frame is kept, the audio is never trimmed and no silence is
 * ever added to the data. The preview of a completed prepared source measures the same
 * narration again and has to reach the same answer, otherwise a narration that was
 * registered and planned at N frames is refused by the preview that re-measures it.
 *
 * The arithmetic is exact. The numerator and the denominator are bigints, so a value such
 * as 1895520 samples at 24000 Hz and 30 fps (2369.4 frames) can never be moved by a
 * floating point division before it is rounded.
 *
 * This module is pure: no disk, no tool, no clock, and it never chooses an error.
 */

export interface AudioFrameRate {
  readonly num: number;
  readonly den: number;
}

/**
 * `ceil(sampleCount * fps.num / (sampleRate * fps.den))`, exactly.
 *
 * `null` means no whole frame count can be stated: an input that is not a positive safe
 * integer, or a result below one frame or above the safe integer range. The caller keeps
 * its own refusal for that case; this function never throws and never rounds the other
 * way to produce a number.
 */
export function ceilAudioFrames(sampleCount: number, sampleRate: number, fps: AudioFrameRate): number | null {
  if (typeof fps !== 'object' || fps === null) return null;
  if (![sampleCount, sampleRate, fps.num, fps.den].every(value => Number.isSafeInteger(value) && value > 0)) return null;
  const numerator = BigInt(sampleCount) * BigInt(fps.num);
  const denominator = BigInt(sampleRate) * BigInt(fps.den);
  const frames = (numerator + denominator - 1n) / denominator;
  if (frames < 1n || frames > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(frames);
}
