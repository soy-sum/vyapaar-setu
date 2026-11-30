"use client";

import { interruptible, speak as browserSpeak } from "@/lib/call/speech";
import type { Voice } from "@/lib/call/useCall";
import { SETU_LINES } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";
import recorded from "./audio.json";
import { ClipLoader } from "./clip-loader";
import { SAMPLE_LANGUAGES } from "./script";

/** "language|line" to file, in the order the lines are first heard. */
const FILES: Record<string, string> = recorded;
/** A download with no new data for this long is stuck, so it is dropped and tried again. */
const STUCK_MS = 4000;
/** How long a line is waited for before the browser's voice, or text, takes over. */
const WAIT_MS = 12_000;

async function download(file: string): Promise<string> {
  const controller = new AbortController();
  let timer = setTimeout(() => controller.abort(), STUCK_MS);
  try {
    const response = await fetch(`/sample/${file}`, { signal: controller.signal });
    if (!response.ok || !response.body) throw new Error(`clip ${response.status}`);
    const reader = response.body.getReader();
    const parts: BlobPart[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), STUCK_MS);
    }
    return URL.createObjectURL(new Blob(parts, { type: "audio/mpeg" }));
  } finally {
    clearTimeout(timer);
  }
}

const loader = new ClipLoader({ download });

const fileFor = (text: string, language: LanguageCode): string | undefined => FILES[`${language}|${text}`];

/** On the start screen: only the two greetings, which are heard first. */
export function loadGreetings() {
  const languages = [SAMPLE_LANGUAGES.seller, SAMPLE_LANGUAGES.buyer];
  loader.load(languages.map((language) => fileFor(SETU_LINES[language].greeting, language)).filter((file) => file !== undefined));
}

/** Once the sample starts: everything else, in script order. */
export function loadSample() {
  loader.load(Object.values(FILES));
}

type Outcome = "done" | "failed" | "skipped";

/** Runs something that can succeed or fail. Skip, and leaving the sample, end it as "skipped". */
async function outcomeOf(signal: AbortSignal, run: (settle: (outcome: Outcome) => void) => () => void): Promise<Outcome> {
  let outcome: Outcome = "skipped";
  let over = false;
  await interruptible(signal, (done) => {
    const cleanUp = run((result) => {
      if (over) return;
      outcome = result;
      done();
    });
    return () => {
      over = true;
      cleanUp();
    };
  });
  return outcome;
}

async function speakClip(file: string, signal: AbortSignal): Promise<Outcome> {
  let url = "";
  const ready = await outcomeOf(signal, (settle) => {
    const limit = setTimeout(() => settle("failed"), WAIT_MS);
    loader.get(file).then(
      (loaded) => {
        url = loaded;
        settle("done");
      },
      () => settle("failed"),
    );
    return () => clearTimeout(limit);
  });
  if (ready !== "done") return ready;

  return outcomeOf(signal, (settle) => {
    const audio = new Audio(url);
    // Covers a browser that never starts, or never reports the end.
    const start = setTimeout(() => audio.currentTime === 0 && settle("failed"), 4000);
    const limit = setTimeout(() => settle("done"), 60_000);
    audio.onended = () => settle("done");
    audio.onerror = () => settle("failed");
    audio.play().catch(() => settle("failed"));
    return () => {
      clearTimeout(start);
      clearTimeout(limit);
      audio.onended = audio.onerror = null;
      audio.pause();
    };
  });
}

/** The sample deal's recorded voices. The browser's own voice is the fallback. */
export const SAMPLE_VOICE: Voice = {
  async speak(text, language, signal) {
    const file = fileFor(text, language);
    const outcome = file ? await speakClip(file, signal) : "failed";
    if (signal.aborted) return false;
    return outcome === "failed" ? browserSpeak(text, language, signal) : true;
  },
};
