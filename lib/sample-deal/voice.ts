"use client";

import { interruptible, speak as browserSpeak } from "@/lib/call/speech";
import type { Voice } from "@/lib/call/useCall";
import type { LanguageCode } from "@/lib/languages";
import recorded from "./audio.json";

const FILES: Record<string, string> = recorded;
const loaded = new Map<string, HTMLAudioElement>();

function clip(text: string, language: LanguageCode): HTMLAudioElement | null {
  const file = FILES[`${language}|${text}`];
  if (!file || typeof Audio === "undefined") return null;
  let audio = loaded.get(file);
  if (!audio) {
    audio = new Audio(`/sample/${file}`);
    audio.preload = "auto";
    loaded.set(file, audio);
  }
  return audio;
}

async function playClip(audio: HTMLAudioElement, signal: AbortSignal): Promise<boolean> {
  let failed = false;
  await interruptible(signal, (done) => {
    const fail = () => {
      failed = true;
      done();
    };
    // Covers a clip that never loads, or a browser that never reports the end.
    const limit = setTimeout(() => (audio.currentTime > 0 ? done() : fail()), 45_000);
    const stall = setTimeout(() => audio.currentTime === 0 && fail(), 6000);
    audio.onended = done;
    audio.onerror = fail;
    audio.currentTime = 0;
    audio.play().catch(fail);
    return () => {
      clearTimeout(limit);
      clearTimeout(stall);
      audio.onended = audio.onerror = null;
      audio.pause();
    };
  });
  return !failed;
}

/** The sample deal's recorded voices. The browser's own voice is the fallback. */
export const SAMPLE_VOICE: Voice = {
  prepare: (text, language) => void clip(text, language)?.load(),
  async speak(text, language, signal) {
    const audio = clip(text, language);
    if (audio && (await playClip(audio, signal))) return true;
    return signal.aborted ? false : browserSpeak(text, language, signal);
  },
};
