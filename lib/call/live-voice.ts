"use client";

import type { LanguageCode } from "@/lib/languages";
import { interruptible, speak as browserSpeak } from "./speech";

interface Clip {
  audioBase64: string;
  mimeType: string;
}

export interface LiveVoiceOptions {
  fetchClip: (text: string, language: LanguageCode) => Promise<Clip>;
  /** Called when a line starts to be heard, with how long its audio took to arrive. */
  onStart: (info: { ttsMs: number | null }) => void;
  /** Called when the service failed and the browser's own voice took over. */
  onFallback: () => void;
}

interface Prepared {
  parts: { text: string; clip: Promise<Clip> }[];
  firstMs: Promise<number>;
}

/**
 * The opening phrase on its own, then the rest. Both are requested at once, so a long
 * line starts playing as soon as its short opening is ready.
 */
export function splitForSpeech(text: string): string[] {
  const match = /^(?:.{3,}?[।.;?!]|.{14,}?,)(?=\s)/su.exec(text);
  if (!match || match[0].length === text.length) return [text];
  return [match[0], text.slice(match[0].length).trim()].filter(Boolean);
}

/** Speaks through our TTS route. Lines can be prepared early so they play without a gap. */
export class LiveVoice {
  private context: AudioContext | null = null;
  private prepared = new Map<string, Prepared>();

  constructor(private readonly options: LiveVoiceOptions) {}

  /** Call from a press: browsers only allow sound after one. */
  unlock() {
    if (typeof AudioContext === "undefined") return;
    this.context ??= new AudioContext();
    void this.context.resume().catch(() => {});
  }

  private key = (text: string, language: LanguageCode) => `${language}:${text}`;

  prepare = (text: string, language: LanguageCode) => {
    const key = this.key(text, language);
    if (this.prepared.has(key)) return;
    const startedAt = performance.now();
    const parts = splitForSpeech(text).map((part) => {
      const clip = this.options.fetchClip(part, language);
      // Handled when the line is spoken; this only stops an early failure being reported as uncaught.
      clip.catch(() => {});
      return { text: part, clip };
    });
    const firstMs = parts[0].clip.then(() => performance.now() - startedAt, () => 0);
    this.prepared.set(key, { parts, firstMs });
  };

  speak = async (text: string, language: LanguageCode, signal: AbortSignal): Promise<boolean> => {
    this.prepare(text, language);
    const key = this.key(text, language);
    const { parts, firstMs } = this.prepared.get(key)!;
    this.prepared.delete(key);
    for (const [index, part] of parts.entries()) {
      try {
        const { audioBase64 } = await part.clip;
        if (signal.aborted) return false;
        const outcome = await this.play(audioBase64, signal, index === 0 ? await firstMs : null);
        if (outcome === "skipped") return true;
      } catch {
        if (signal.aborted) return false;
        // Say only what has not been heard yet.
        const rest = parts.slice(index).map((entry) => entry.text).join(" ");
        this.options.onFallback();
        this.options.onStart({ ttsMs: null });
        return browserSpeak(rest, language, signal);
      }
    }
    return true;
  };

  private async play(audioBase64: string, signal: AbortSignal, ttsMs: number | null): Promise<"ended" | "skipped"> {
    const context = this.context;
    if (!context) throw new Error("no audio output");
    const bytes = Uint8Array.from(atob(audioBase64), (char) => char.charCodeAt(0));
    const buffer = await context.decodeAudioData(bytes.buffer);
    if (signal.aborted) return "skipped";
    if (context.state !== "running") await context.resume();
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    let ended = false;
    await interruptible(signal, (done) => {
      const finish = () => {
        ended = true;
        done();
      };
      source.onended = finish;
      // Some browsers drop onended if the tab is hidden.
      const limit = setTimeout(finish, buffer.duration * 1000 + 1500);
      source.start();
      this.options.onStart({ ttsMs });
      return () => {
        clearTimeout(limit);
        source.onended = null;
        try {
          source.stop();
        } catch {
          // Already finished.
        }
      };
    });
    return ended ? "ended" : "skipped";
  }

  clear() {
    this.prepared.clear();
  }
}
