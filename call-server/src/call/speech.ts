// The speech services a call uses, behind small interfaces so tests can stand in for them.

import type { LanguageCode } from "@/lib/languages";
import type { Log } from "../log.js";
import { SarvamStt } from "../sarvam/stt.js";
import { SarvamTtsStream, synthesizeRest } from "../sarvam/tts.js";

export interface Listener {
  /** Raw 8 kHz PCM16 bytes. */
  send(bytes: Buffer): void;
  close(): void;
}

export interface Voice {
  /** Streams audio for live text; resolves once all of it has arrived. */
  speak(text: string, onAudio: (bytes: Buffer) => void): Promise<void>;
  close(): void;
}

export interface Speech {
  listen(language: LanguageCode, events: { onFinal: (text: string) => void; onSpeechEnd?: () => void }): Listener;
  voice(language: LanguageCode): Voice;
  /** A fixed phrase as audio; the same text is synthesised once and then cached. */
  phrase(text: string, language: LanguageCode): Promise<Buffer>;
}

export class SarvamSpeech implements Speech {
  private readonly cache = new Map<string, Promise<Buffer>>();

  constructor(private readonly apiKey: string, private readonly log: Log) {}

  listen(language: LanguageCode, events: { onFinal: (text: string) => void; onSpeechEnd?: () => void }): Listener {
    const stt = new SarvamStt(this.apiKey, language, { ...events, onError: (code, fatal) => fatal && this.log.warn("stt failed", { code }) }, this.log);
    stt.open();
    return stt;
  }

  voice(language: LanguageCode): Voice {
    const voice = new SarvamTtsStream(this.apiKey, language, this.log);
    voice.warm();
    return voice;
  }

  phrase(text: string, language: LanguageCode): Promise<Buffer> {
    const key = `${language}|${text}`;
    let audio = this.cache.get(key);
    if (!audio) {
      audio = synthesizeRest(this.apiKey, text, language);
      // A failed phrase is tried again next time instead of staying broken.
      audio.catch(() => this.cache.delete(key));
      this.cache.set(key, audio);
    }
    return audio;
  }
}
