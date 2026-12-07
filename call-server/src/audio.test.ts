import { describe, expect, it } from "vitest";
import { base64ToPcm, chunkForExotel, concatPcm, FRAME_BYTES, MIN_CHUNK_BYTES, OutgoingChunker, pcmToBase64, rms, stripWavHeader, tone } from "./audio.js";
import { EndpointDetector } from "./endpoint.js";
import { TurnTimer } from "./timing.js";

describe("PCM conversion", () => {
  it("round-trips through base64 as 16-bit little-endian", () => {
    const pcm = Int16Array.from([0, 1, -1, 32767, -32768, 1234]);
    const b64 = pcmToBase64(pcm);
    expect([...Buffer.from(b64, "base64").subarray(0, 6)]).toEqual([0, 0, 1, 0, 0xff, 0xff]);
    expect([...base64ToPcm(b64)]).toEqual([...pcm]);
  });

  it("ignores a trailing odd byte", () => {
    expect(base64ToPcm(Buffer.from([1, 0, 7]).toString("base64")).length).toBe(1);
  });

  it("joins pieces in order", () => {
    expect([...concatPcm([Int16Array.from([1, 2]), Int16Array.from([3])])]).toEqual([1, 2, 3]);
  });
});

describe("chunks sent to Exotel", () => {
  it("are whole 20 ms frames and at least 3.2 KB, with the tail padded by silence", () => {
    const bytes = Buffer.alloc(10_123, 7);
    const chunks = chunkForExotel(bytes);
    for (const chunk of chunks) {
      expect(chunk.length % FRAME_BYTES).toBe(0);
      expect(chunk.length).toBeGreaterThanOrEqual(MIN_CHUNK_BYTES);
    }
    const joined = Buffer.concat(chunks);
    expect(joined.subarray(0, bytes.length).equals(bytes)).toBe(true);
    expect(joined.subarray(bytes.length).every((b) => b === 0)).toBe(true);
  });

  it("a short sound still becomes one full minimum chunk", () => {
    const chunks = chunkForExotel(Buffer.alloc(100, 1));
    expect(chunks.map((c) => c.length)).toEqual([MIN_CHUNK_BYTES]);
  });

  it("sends as soon as a minimum chunk is ready, and reset drops the rest", () => {
    const sent: number[] = [];
    const chunker = new OutgoingChunker((c) => sent.push(c.length));
    chunker.push(Buffer.alloc(3000));
    expect(sent).toEqual([]);
    chunker.push(Buffer.alloc(500));
    expect(sent).toEqual([3200]);
    chunker.reset();
    chunker.end();
    expect(sent).toEqual([3200]);
  });
});

describe("WAV header", () => {
  it("is removed when present and left alone otherwise", () => {
    const data = Buffer.from([1, 2, 3, 4]);
    const header = Buffer.alloc(44);
    header.write("RIFF", 0, "ascii");
    header.write("WAVE", 8, "ascii");
    header.write("fmt ", 12, "ascii");
    header.writeUInt32LE(16, 16);
    header.write("data", 36, "ascii");
    header.writeUInt32LE(4, 40);
    expect([...stripWavHeader(Buffer.concat([header, data]))]).toEqual([1, 2, 3, 4]);
    expect([...stripWavHeader(data)]).toEqual([1, 2, 3, 4]);
  });
});

describe("end-of-speech detector", () => {
  it("finds speech and its end after the quiet gap, and ignores clicks", () => {
    const detector = new EndpointDetector({ silenceMs: 600 });
    expect(detector.push(tone(40, 440, 0.3))).toEqual([]); // a click
    expect(detector.push(new Int16Array(8000))).toEqual([]);
    const start = detector.push(tone(1000, 440, 0.3));
    expect(start[0]?.type).toBe("speech_start");
    const end = detector.push(new Int16Array(8 * 800));
    expect(end).toHaveLength(1);
    expect(end[0]).toMatchObject({ type: "speech_end" });
    if (end[0].type === "speech_end") expect(end[0].atMs - end[0].lastVoiceMs).toBeGreaterThanOrEqual(600);
  });

  it("measures loudness", () => {
    expect(rms(new Int16Array(100))).toBe(0);
    expect(rms(tone(100, 440, 0.5))).toBeGreaterThan(0.3);
  });
});

describe("turn timer", () => {
  it("measures stages from the end of speech, keeping early marks", () => {
    let now = 1000;
    const timer = new TurnTimer(() => now);
    now = 1600;
    timer.mark("sttSpeechEnd");
    now = 1900;
    timer.start(1000);
    timer.mark("transcript");
    now = 2300;
    timer.mark("firstAudioSent", { once: true });
    now = 2500;
    timer.mark("firstAudioSent", { once: true });
    expect(timer.finish()).toEqual({ sttSpeechEnd: 600, transcript: 900, firstAudioSent: 1300 });
    expect(timer.finish()).toBeNull();
    expect(TurnTimer.summary([{ transcript: 900 }, { transcript: 1100 }])).toMatchObject({ transcript_avg: 1000, transcript_max: 1100 });
  });
});
