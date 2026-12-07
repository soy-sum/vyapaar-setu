// M1 echo test: after you stop speaking, you hear what you said. Proves audio both ways.

import { concatPcm, msToSamples, samplesToMs } from "../audio.js";
import { EndpointDetector } from "../endpoint.js";
import type { Log } from "../log.js";
import type { LegRef, TelephonyAdapter } from "../telephony.js";

const PRE_ROLL_MS = 300;
const MAX_TURN_MS = 10_000;

export class EchoMode {
  private readonly detector = new EndpointDetector();
  private recent: Int16Array[] = [];
  private turn: Int16Array[] = [];
  private playing = false;
  private turns = 0;

  constructor(private readonly ref: LegRef, private readonly phone: TelephonyAdapter, private readonly log: Log) {}

  audio(pcm: Int16Array): void {
    if (this.playing) return; // Half-duplex: our own playback is not recorded.
    // Keep a little audio from before speech is detected, so the first syllable is not cut.
    this.recent.push(pcm);
    while (this.recent.length > 1 && this.recent.slice(1).reduce((n, p) => n + p.length, 0) > msToSamples(PRE_ROLL_MS)) this.recent.shift();
    for (const event of this.detector.push(pcm)) {
      if (event.type === "speech_start") {
        this.turn = [...this.recent];
      } else {
        this.play();
        return;
      }
    }
    if (this.detector.inSpeech) {
      this.turn.push(pcm);
      if (samplesToMs(this.turn.reduce((n, p) => n + p.length, 0)) > MAX_TURN_MS) {
        this.detector.reset();
        this.play();
      }
    }
  }

  private play() {
    const recording = concatPcm(this.turn);
    this.turn = [];
    if (recording.length === 0) return;
    this.turns += 1;
    this.playing = true;
    this.log.info("echo: playing back", { turn: this.turns, ms: Math.round(samplesToMs(recording.length)) });
    this.phone.sendAudio(this.ref, recording);
    this.phone.sendMark(this.ref, `echo-${this.turns}`);
  }

  mark(name: string): void {
    if (name.startsWith("echo-")) {
      this.playing = false;
      this.detector.reset();
    }
  }

  close(): void {}
}
