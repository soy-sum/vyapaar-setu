// Telephone audio: 16-bit signed, little-endian, mono PCM at 8 kHz ("slin"), carried as base64.

export const SAMPLE_RATE = 8000;
export const BYTES_PER_SAMPLE = 2;
/** 20 ms at 8 kHz. Exotel wants every chunk we send to be a multiple of this. */
export const FRAME_BYTES = 320;
/** Exotel's smallest chunk for audio we send (3.2 KB). */
export const MIN_CHUNK_BYTES = 3200;
/** Exotel's largest chunk is 100 KB; we stay far below so "clear" stays responsive. */
export const MAX_CHUNK_BYTES = 8000;

export function base64ToPcm(payload: string): Int16Array {
  const bytes = Buffer.from(payload, "base64");
  const samples = new Int16Array(bytes.length >> 1);
  for (let i = 0; i < samples.length; i++) samples[i] = bytes.readInt16LE(i * 2);
  return samples;
}

export function pcmToBuffer(pcm: Int16Array): Buffer {
  const bytes = Buffer.alloc(pcm.length * 2);
  for (let i = 0; i < pcm.length; i++) bytes.writeInt16LE(pcm[i], i * 2);
  return bytes;
}

export function pcmToBase64(pcm: Int16Array): string {
  return pcmToBuffer(pcm).toString("base64");
}

export function bufferToPcm(bytes: Buffer): Int16Array {
  const samples = new Int16Array(bytes.length >> 1);
  for (let i = 0; i < samples.length; i++) samples[i] = bytes.readInt16LE(i * 2);
  return samples;
}

export function concatPcm(parts: Int16Array[]): Int16Array {
  const out = new Int16Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export const msToSamples = (ms: number) => Math.round((ms * SAMPLE_RATE) / 1000);
export const samplesToMs = (samples: number) => (samples * 1000) / SAMPLE_RATE;

/**
 * Collects outgoing audio and hands it over in chunks Exotel accepts: whole 20 ms frames,
 * at least 3.2 KB each. `end()` pads the last piece with silence instead of leaving a short packet.
 */
export class OutgoingChunker {
  private pending = Buffer.alloc(0);

  constructor(private readonly send: (chunk: Buffer) => void, private readonly maxBytes = MAX_CHUNK_BYTES) {}

  push(bytes: Buffer): void {
    this.pending = Buffer.concat([this.pending, bytes]);
    while (this.pending.length >= this.maxBytes) {
      this.send(this.pending.subarray(0, this.maxBytes));
      this.pending = this.pending.subarray(this.maxBytes);
    }
    // Send early once a minimum chunk is ready, so the first audio is not held back.
    if (this.pending.length >= MIN_CHUNK_BYTES) {
      const whole = this.pending.length - (this.pending.length % FRAME_BYTES);
      this.send(this.pending.subarray(0, whole));
      this.pending = this.pending.subarray(whole);
    }
  }

  end(): void {
    if (this.pending.length === 0) return;
    const size = Math.max(MIN_CHUNK_BYTES, Math.ceil(this.pending.length / FRAME_BYTES) * FRAME_BYTES);
    const chunk = Buffer.alloc(size);
    this.pending.copy(chunk);
    this.pending = Buffer.alloc(0);
    this.send(chunk);
  }

  reset(): void {
    this.pending = Buffer.alloc(0);
  }
}

/** Splits a whole recording into chunks Exotel accepts. */
export function chunkForExotel(bytes: Buffer, maxBytes = MAX_CHUNK_BYTES): Buffer[] {
  const chunks: Buffer[] = [];
  const chunker = new OutgoingChunker((chunk) => chunks.push(Buffer.from(chunk)), maxBytes);
  chunker.push(bytes);
  chunker.end();
  return chunks;
}

/** If the bytes are a WAV file, returns only its PCM data; otherwise returns them unchanged. */
export function stripWavHeader(bytes: Buffer): Buffer {
  if (bytes.length < 12 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") return bytes;
  let at = 12;
  while (at + 8 <= bytes.length) {
    const id = bytes.toString("ascii", at, at + 4);
    const size = bytes.readUInt32LE(at + 4);
    if (id === "data") return bytes.subarray(at + 8, Math.min(bytes.length, at + 8 + size));
    at += 8 + size + (size % 2);
  }
  return Buffer.alloc(0);
}

/** Loudness of a piece of audio, 0 to 1. */
export function rms(pcm: Int16Array): number {
  if (pcm.length === 0) return 0;
  let sum = 0;
  for (const sample of pcm) sum += sample * sample;
  return Math.sqrt(sum / pcm.length) / 32768;
}

/** A sine tone, used for the chime and in tests. */
export function tone(ms: number, hz: number, level = 0.2): Int16Array {
  const out = new Int16Array(msToSamples(ms));
  for (let i = 0; i < out.length; i++) {
    const fade = Math.min(1, i / 80, (out.length - i) / 80);
    out[i] = Math.round(Math.sin((2 * Math.PI * hz * i) / SAMPLE_RATE) * level * fade * 32767);
  }
  return out;
}

export const silence = (ms: number) => new Int16Array(msToSamples(ms));
