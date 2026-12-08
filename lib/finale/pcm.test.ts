import { describe, expect, it } from "vitest";
import { bytesToFloat, Downsampler, FRAME_SAMPLES, Framer, int16ToBytes, level } from "./pcm";

const sine = (rate: number, hz: number, seconds: number, amplitude = 0.5) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => amplitude * Math.sin((2 * Math.PI * hz * i) / rate));

describe("browser audio for app calls", () => {
  it("brings 48 kHz down to 8 kHz, keeping its place across uneven chunks", () => {
    const input = sine(48000, 300, 1);
    const whole = new Downsampler(48000).push(input);
    expect(whole.length).toBe(8000);
    const chunked = new Downsampler(48000);
    const parts: number[] = [];
    for (let at = 0; at < input.length; at += 128) parts.push(...chunked.push(input.subarray(at, at + 128)));
    expect(parts.length).toBe(8000);
    expect(Math.max(...parts.map((v, i) => Math.abs(v - whole[i])))).toBeLessThanOrEqual(1);
    // A 300 Hz tone keeps most of its strength.
    expect(Math.max(...whole)).toBeGreaterThan(0.45 * 32767);
  });

  it("handles 44.1 kHz too", () => {
    expect(new Downsampler(44100).push(sine(44100, 300, 1)).length).toBe(8000);
  });

  it("sends whole 20 ms frames only", () => {
    const framer = new Framer();
    expect(framer.push(new Int16Array(100))).toEqual([]);
    const frames = framer.push(new Int16Array(250));
    expect(frames.map((f) => f.length)).toEqual([FRAME_SAMPLES, FRAME_SAMPLES]);
    expect(framer.push(new Int16Array(129))).toHaveLength(0); // 30 left over + 129 = 159
    expect(framer.push(new Int16Array(1))).toHaveLength(1);
  });

  it("round-trips samples as little-endian bytes", () => {
    const bytes = int16ToBytes(Int16Array.from([0, 1, -1, 32767, -32768]));
    expect([...new Uint8Array(bytes).slice(0, 6)]).toEqual([0, 0, 1, 0, 255, 255]);
    expect([...bytesToFloat(bytes)].map((v) => Math.round(v * 32768))).toEqual([0, 1, -1, 32767, -32768]);
  });

  it("meters loudness", () => {
    expect(level(new Float32Array(100))).toBe(0);
    expect(level(sine(8000, 300, 0.1, 0.1))).toBeGreaterThan(0.2);
  });
});
