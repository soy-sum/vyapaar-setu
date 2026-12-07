// A simple loudness-based end-of-speech detector. It marks when someone last spoke, which is
// where turn timings start, and it ends turns in echo mode where no speech-to-text runs.

import { rms, samplesToMs } from "./audio.js";

export interface EndpointOptions {
  /** Loudness above which audio counts as speech. Phone noise is usually below 0.01. */
  threshold?: number;
  /** Speech must last this long to start a turn. */
  minSpeechMs?: number;
  /** This much quiet after speech ends the turn. */
  silenceMs?: number;
}

export type EndpointEvent = { type: "speech_start"; atMs: number } | { type: "speech_end"; atMs: number; lastVoiceMs: number };

export class EndpointDetector {
  private readonly threshold: number;
  private readonly minSpeechMs: number;
  private readonly silenceMs: number;
  /** Position in the stream, from the samples seen so far. */
  private clockMs = 0;
  private voicedMs = 0;
  private speaking = false;
  private lastVoiceAtMs = 0;

  constructor(options: EndpointOptions = {}) {
    this.threshold = options.threshold ?? 0.02;
    this.minSpeechMs = options.minSpeechMs ?? 200;
    this.silenceMs = options.silenceMs ?? 700;
  }

  /** Stream time (ms) of the last loud frame. */
  get lastVoiceMs(): number {
    return this.lastVoiceAtMs;
  }

  get inSpeech(): boolean {
    return this.speaking;
  }

  push(pcm: Int16Array): EndpointEvent[] {
    const events: EndpointEvent[] = [];
    // Look at 20 ms frames so one long chunk is judged fairly.
    for (let at = 0; at < pcm.length; at += 160) {
      const frame = pcm.subarray(at, at + 160);
      const ms = samplesToMs(frame.length);
      this.clockMs += ms;
      const loud = rms(frame) >= this.threshold;
      if (loud) {
        this.voicedMs += ms;
        this.lastVoiceAtMs = this.clockMs;
        if (!this.speaking && this.voicedMs >= this.minSpeechMs) {
          this.speaking = true;
          events.push({ type: "speech_start", atMs: this.clockMs });
        }
      } else if (!this.speaking) {
        // Short noises do not add up to speech.
        this.voicedMs = Math.max(0, this.voicedMs - ms);
      } else if (this.clockMs - this.lastVoiceAtMs >= this.silenceMs) {
        this.speaking = false;
        this.voicedMs = 0;
        events.push({ type: "speech_end", atMs: this.clockMs, lastVoiceMs: this.lastVoiceAtMs });
      }
    }
    return events;
  }

  reset(): void {
    this.voicedMs = 0;
    this.speaking = false;
  }
}
