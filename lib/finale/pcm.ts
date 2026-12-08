// Audio maths for the seller's browser on an app call. The call server speaks telephone
// audio (8 kHz mono PCM16), so the microphone is brought down to that and Setu's audio is
// played at that rate. Pure functions, so they are tested without a browser.

export const CALL_RATE = 8000;
/** 20 ms at 8 kHz: what the browser sends each time. */
export const FRAME_SAMPLES = 160;

const toInt16 = (value: number) => Math.max(-32768, Math.min(32767, Math.round(value * 32767)));

/**
 * Brings microphone audio (usually 48 or 44.1 kHz) down to 8 kHz by averaging each output
 * sample's window, which also filters out what 8 kHz cannot carry. Keeps its place across chunks.
 */
export class Downsampler {
  private carry = new Float32Array(0);
  private position = 0;
  private readonly ratio: number;

  constructor(inputRate: number, outputRate = CALL_RATE) {
    if (inputRate < outputRate) throw new Error("Input rate must be at least the output rate");
    this.ratio = inputRate / outputRate;
  }

  push(input: Float32Array): Int16Array {
    const data = new Float32Array(this.carry.length + input.length);
    data.set(this.carry);
    data.set(input, this.carry.length);
    const out: number[] = [];
    let position = this.position;
    while (position + this.ratio <= data.length) {
      const start = Math.floor(position);
      const end = Math.max(start + 1, Math.floor(position + this.ratio));
      let sum = 0;
      for (let i = start; i < end; i++) sum += data[i];
      out.push(toInt16(sum / (end - start)));
      position += this.ratio;
    }
    const keep = Math.floor(position);
    this.carry = data.slice(keep);
    this.position = position - keep;
    return Int16Array.from(out);
  }
}

/** Collects samples and hands them out in whole 20 ms frames. */
export class Framer {
  private pending: number[] = [];

  push(samples: Int16Array): Int16Array[] {
    for (const sample of samples) this.pending.push(sample);
    const frames: Int16Array[] = [];
    while (this.pending.length >= FRAME_SAMPLES) frames.push(Int16Array.from(this.pending.splice(0, FRAME_SAMPLES)));
    return frames;
  }
}

/** Little-endian bytes, as the call server reads them. */
export function int16ToBytes(samples: Int16Array): ArrayBuffer {
  const bytes = new ArrayBuffer(samples.length * 2);
  const view = new DataView(bytes);
  samples.forEach((sample, i) => view.setInt16(i * 2, sample, true));
  return bytes;
}

export function bytesToFloat(bytes: ArrayBuffer): Float32Array<ArrayBuffer> {
  const view = new DataView(bytes);
  const out = new Float32Array(Math.floor(bytes.byteLength / 2));
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 32768;
  return out;
}

/** Loudness 0..1, for the microphone meter. */
export function level(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const s of samples) sum += s * s;
  return Math.min(1, Math.sqrt(sum / samples.length) * 4);
}
