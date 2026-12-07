// M1 Sarvam test: you speak (Hindi by default), the final transcript is logged, then Bulbul
// speaks a fixed sentence back. Every turn logs its timings, measured from the last loud
// audio frame (when you actually stopped talking).

import { bufferToPcm, pcmToBuffer, silence, tone } from "../audio.js";
import { EndpointDetector } from "../endpoint.js";
import type { Log } from "../log.js";
import { SarvamStt } from "../sarvam/stt.js";
import { SarvamTtsStream } from "../sarvam/tts.js";
import type { LegRef, TelephonyAdapter } from "../telephony.js";
import { TurnTimer, type TurnTiming } from "../timing.js";

export const GREETING: Record<string, string> = {
  hi: "नमस्ते! यह व्यापार सेतु की टेस्ट कॉल है। बीप के बाद कुछ बोलिए।",
  bn: "নমস্কার! এটা ব্যাপার সেতুর টেস্ট কল। বিপের পরে কিছু বলুন।",
};
export const REPLY: Record<string, string> = {
  hi: "आपकी बात मिल गई। यह सेतु की आवाज़ है। फिर से कुछ बोलिए।",
  bn: "আপনার কথা পেয়েছি। এটা সেতুর গলা। আবার কিছু বলুন।",
};

export class SarvamTestMode {
  private readonly stt: SarvamStt;
  private readonly tts: SarvamTtsStream;
  private readonly detector = new EndpointDetector();
  private readonly timer = new TurnTimer();
  private speaking = false;
  private playCount = 0;
  private lastVoiceWall = 0;
  readonly timings: TurnTiming[] = [];

  constructor(
    private readonly ref: LegRef,
    private readonly phone: TelephonyAdapter,
    private readonly log: Log,
    apiKey: string,
    private readonly language = "hi",
  ) {
    this.stt = new SarvamStt(apiKey, language, {
      onSpeechEnd: () => this.timer.mark("sttSpeechEnd"),
      onFinal: (text) => this.final(text),
      onError: (code, fatal) => fatal && this.log.warn("stt failed", { code }),
    }, log);
    this.tts = new SarvamTtsStream(apiKey, language, log);
    this.stt.open();
    this.tts.warm();
  }

  /** The audio stream is open: greet, then beep. */
  connected(): void {
    void this.say(GREETING[this.language] ?? GREETING.hi, true);
  }

  audio(pcm: Int16Array): void {
    // While Setu speaks, the recogniser hears silence, so it never transcribes our own voice.
    if (this.speaking) {
      this.stt.send(pcmToBuffer(silence(Math.round((pcm.length * 1000) / 8000))));
      return;
    }
    this.stt.send(pcmToBuffer(pcm));
    const before = this.detector.lastVoiceMs;
    this.detector.push(pcm);
    if (this.detector.lastVoiceMs !== before) this.lastVoiceWall = Date.now();
  }

  private final(text: string) {
    if (this.speaking) return;
    if (!text) {
      this.log.info("sarvam: empty transcript");
      return;
    }
    // Start the turn's clock at the moment the caller last made a sound.
    this.timer.start(this.lastVoiceWall || Date.now());
    this.timer.mark("transcript");
    this.log.info("sarvam: transcript", { leg: `${this.ref.sessionId}:${this.ref.leg}`, text });
    void this.say(REPLY[this.language] ?? REPLY.hi, false);
  }

  private async say(text: string, beepAfter: boolean) {
    this.speaking = true;
    let first = true;
    try {
      await this.tts.speak(text, (bytes) => {
        if (first) {
          first = false;
          this.timer.mark("ttsFirstAudio");
        }
        this.phone.sendAudio(this.ref, bufferToPcm(bytes));
        this.timer.mark("firstAudioSent", { once: true });
      });
    } catch (error) {
      this.log.warn("sarvam: speech failed", { error: String((error as Error).message ?? error) });
    }
    if (beepAfter) this.phone.sendAudio(this.ref, tone(180, 880));
    this.playCount += 1;
    this.phone.sendMark(this.ref, `say-${this.playCount}`);
    const timing = this.timer.finish();
    if (timing) {
      this.timings.push(timing);
      this.log.info("turn timing", { turn: this.timings.length, ...timing });
      if (this.timings.length % 5 === 0) this.log.info("timing summary", TurnTimer.summary(this.timings.slice(-5)));
    }
  }

  mark(name: string): void {
    if (name === `say-${this.playCount}`) {
      this.speaking = false;
      this.detector.reset();
    }
  }

  close(): void {
    this.stt.close();
    this.tts.close();
  }
}
