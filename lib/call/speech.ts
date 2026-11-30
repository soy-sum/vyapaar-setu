"use client";

// Browser voices for the sample deal (and later, the fallback when TTS fails).
// Every path ends: a missing voice, a stuck utterance or a skip never freezes the call.

let finishCurrent: (() => void) | null = null;

/** Ends the line being spoken and moves on. */
export function skipSpeech() {
  finishCurrent?.();
}

const synth = () => (typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null);

async function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  const engine = synth();
  if (!engine) return [];
  const ready = engine.getVoices();
  if (ready.length > 0) return ready;
  // Chrome fills the list late the first time.
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      engine.removeEventListener("voiceschanged", done);
      resolve(engine.getVoices());
    };
    const timer = setTimeout(done, 1000);
    engine.addEventListener("voiceschanged", done);
  });
}

let voices: Promise<SpeechSynthesisVoice[]> | null = null;

export async function findVoice(language: string): Promise<SpeechSynthesisVoice | null> {
  voices ??= loadVoices();
  const list = await voices;
  if (list.length === 0) voices = null;
  const wanted = language.toLowerCase();
  const code = (voice: SpeechSynthesisVoice) => voice.lang.toLowerCase().replace("_", "-");
  return (
    list.find((voice) => code(voice) === wanted) ??
    list.find((voice) => code(voice).split("-")[0] === wanted.split("-")[0]) ??
    null
  );
}

/** Runs something that ends by itself, on skip, or on abort. run() returns its clean-up. */
export function interruptible(signal: AbortSignal, run: (done: () => void) => () => void): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    let settled = false;
    let cleanUp: (() => void) | null = null;
    const done = () => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", done);
      if (finishCurrent === done) finishCurrent = null;
      cleanUp?.();
      resolve();
    };
    signal.addEventListener("abort", done);
    finishCurrent = done;
    cleanUp = run(done);
    if (settled) cleanUp();
  });
}

/** Resolves after ms, on skip, or on abort. */
export function pause(ms: number, signal: AbortSignal): Promise<void> {
  return interruptible(signal, (done) => {
    const timer = setTimeout(done, ms);
    return () => clearTimeout(timer);
  });
}

function say(text: string, voice: SpeechSynthesisVoice, signal: AbortSignal): Promise<"done" | "failed" | "skipped"> {
  const engine = synth()!;
  return new Promise((resolve) => {
    if (signal.aborted) return resolve("skipped");
    let settled = false;
    const finish = (outcome: "done" | "failed" | "skipped") => {
      if (settled) return;
      settled = true;
      clearTimeout(limit);
      clearTimeout(startLimit);
      signal.removeEventListener("abort", skip);
      if (finishCurrent === skip) finishCurrent = null;
      if (outcome !== "done") engine.cancel();
      resolve(outcome);
    };
    const skip = () => finish("skipped");
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.onend = () => finish("done");
    utterance.onerror = () => finish("failed");
    utterance.onstart = () => clearTimeout(startLimit);
    // Some browsers never fire start or end.
    const startLimit = setTimeout(() => finish("failed"), 4000);
    const limit = setTimeout(() => finish("done"), 4000 + text.length * 160);
    signal.addEventListener("abort", skip);
    finishCurrent = skip;
    engine.cancel();
    engine.speak(utterance);
  });
}

/** Speaks, or if that is not possible waits long enough to read. Returns whether it was spoken. */
export async function speak(text: string, language: string, signal: AbortSignal): Promise<boolean> {
  const readingTime = (length: number) => Math.min(6000, 900 + length * 35);
  const voice = await findVoice(language);
  if (signal.aborted) return false;
  if (!voice) {
    await pause(readingTime(text.length), signal);
    return false;
  }
  // Chrome cuts off long utterances, so speak sentence by sentence ("2.5" has no space, so it stays whole).
  const sentences = text.split(/(?<=[।.;?!])\s+/).filter(Boolean);
  for (const [index, sentence] of sentences.entries()) {
    const outcome = await say(sentence, voice, signal);
    if (signal.aborted || outcome === "skipped") return true;
    if (outcome === "failed") {
      await pause(readingTime(sentences.slice(index).join(" ").length), signal);
      return false;
    }
  }
  return true;
}
