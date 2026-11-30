"use client";

/** Below this (about -46 dB) even a whisper into a laptop mic is louder. */
export const SILENCE_LEVEL = 0.005;

const WINDOW_SECONDS = 0.05;
/** The click of pressing and releasing the button is not speech. */
const PRESS_SECONDS = 0.15;
const RELEASE_SECONDS = 0.1;

export function withoutClicks(samples: Float32Array, sampleRate: number): Float32Array {
  const start = Math.round(sampleRate * PRESS_SECONDS);
  const end = samples.length - Math.round(sampleRate * RELEASE_SECONDS);
  return end > start ? samples.subarray(start, end) : samples;
}

/** The loudest short stretch, so one clear word in a long pause still counts as speech. */
export function loudestWindow(samples: Float32Array, sampleRate: number): number {
  const size = Math.max(1, Math.round(sampleRate * WINDOW_SECONDS));
  let loudest = 0;
  for (let start = 0; start < samples.length; start += size) {
    const end = Math.min(start + size, samples.length);
    let sum = 0;
    for (let index = start; index < end; index++) sum += samples[index] * samples[index];
    loudest = Math.max(loudest, Math.sqrt(sum / (end - start)));
  }
  return loudest;
}

/** True only when the recording is certainly near-silent. If it cannot be read, let it through. */
export async function isSilent(audio: Blob): Promise<boolean> {
  if (typeof OfflineAudioContext === "undefined") return false;
  try {
    const buffer = await new OfflineAudioContext(1, 1, 16_000).decodeAudioData(await audio.arrayBuffer());
    return loudestWindow(withoutClicks(buffer.getChannelData(0), buffer.sampleRate), buffer.sampleRate) < SILENCE_LEVEL;
  } catch {
    return false;
  }
}
