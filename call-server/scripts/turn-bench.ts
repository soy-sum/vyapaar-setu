// Turn latency as the call server now runs it (12 Dec): turns with figures wait for the full
// check, with the default and backup models asked at once (first valid answer wins); turns
// without figures are spoken from the streamed, translation-only answer, at its first safe
// sentence. Turn time = speech-to-text (measured on a phone) + that + Bulbul's first audio.
// Usage: npm run turn:bench -- [rounds]

import { mkdirSync, writeFileSync } from "node:fs";
import { hasFigures } from "@/lib/deal/figures";
import { LlmProvider } from "@/lib/providers/llm";
import { BENCH_TURNS } from "../bench/turns.js";
import { loadEnvFile } from "../src/config.js";
import { SentenceSplitter, safeToSpeakEarly, streamTranslation } from "../src/call/fast-translate.js";
import { modelsFromEnv } from "../src/call/race.js";

loadEnvFile();
const STT_MS = 950; // end of speech → final transcript, real phone, 8 Dec 2026
const TTS_FIRST_MS = 205; // Bulbul first audio, median of the 12 Dec benchmark
const rounds = Number(process.argv[2]) || 1;
const { primary, backup } = modelsFromEnv(process.env);
const contenders = [primary, ...(backup ? [backup] : [])].map((m) => ({ name: m.model, llm: new LlmProvider(m) }));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };

async function fullCheck(turn: (typeof BENCH_TURNS)[number]): Promise<{ ms: number; model: string } | null> {
  const began = Date.now();
  const input = { text: turn.text, party: turn.side, from: turn.from, to: turn.to, context: "" };
  try {
    return await Promise.any(contenders.map(async (c) => { await c.llm.extract(input); return { ms: Date.now() - began, model: c.name }; }));
  } catch {
    return null;
  }
}

async function fastFirstSentence(turn: (typeof BENCH_TURNS)[number]): Promise<number | null> {
  const began = Date.now();
  const controller = new AbortController();
  let first: number | null = null;
  let stopped = false;
  const splitter = new SentenceSplitter((sentence) => {
    if (stopped || first !== null) return;
    if (!safeToSpeakEarly(sentence, turn.to)) stopped = true;
    else first = Date.now() - began;
  });
  try {
    await streamTranslation(primary, { text: turn.text, party: turn.side, from: turn.from, to: turn.to }, (chunk) => splitter.push(chunk), AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]));
    splitter.end();
  } catch {
    return null;
  }
  return stopped ? null : first;
}

const rows: { id: string; figures: boolean; path: "fast" | "full" | "failed"; ms: number; turn: number }[] = [];
for (let round = 1; round <= rounds; round++) {
  for (const turn of BENCH_TURNS) {
    const figures = hasFigures(turn.text);
    let path: "fast" | "full" | "failed" = "full";
    let ms: number | null = null;
    if (!figures) {
      ms = await fastFirstSentence(turn);
      if (ms !== null) path = "fast";
    }
    if (ms === null) {
      const full = await fullCheck(turn);
      ms = full?.ms ?? null;
      if (ms === null) path = "failed";
    }
    // A failed turn counts as the 6 s deadline, as on a call.
    const value = ms ?? 6000;
    rows.push({ id: turn.id, figures, path, ms: value, turn: STT_MS + value + TTS_FIRST_MS });
    process.stdout.write(path === "fast" ? "f" : path === "full" ? "." : "x");
    await sleep(9000);
  }
}
const turns = rows.map((r) => r.turn);
const summary = {
  turns: rows.length,
  withoutFigures: rows.filter((r) => !r.figures).length,
  fastPathUsed: rows.filter((r) => r.path === "fast").length,
  failed: rows.filter((r) => r.path === "failed").length,
  interpreter_p50: pct(rows.map((r) => r.ms), 50),
  interpreter_p90: pct(rows.map((r) => r.ms), 90),
  turn_p50: pct(turns, 50),
  turn_p90: pct(turns, 90),
  fast_turn_p50: pct(rows.filter((r) => r.path === "fast").map((r) => r.turn), 50),
  figure_turn_p90: pct(rows.filter((r) => r.figures).map((r) => r.turn), 90),
};
console.log(`\nModels: ${contenders.map((c) => c.name).join(" + ")} (at once) · fast path: ${primary.model}, streamed`);
console.table(rows.map((r) => ({ id: r.id, figures: r.figures, path: r.path, ms: r.ms, turn: r.turn })));
console.log(summary);
mkdirSync("bench/results", { recursive: true });
const file = `bench/results/turns-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
writeFileSync(file, JSON.stringify({ sttMs: STT_MS, ttsFirstMs: TTS_FIRST_MS, summary, rows }, null, 1));
console.log(`Results: ${file}`);
