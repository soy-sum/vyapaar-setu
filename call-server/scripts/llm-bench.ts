// Benchmarks interpreter models on the 20 saved turns (bench/turns.ts), as on a call: the
// prototype's LlmProvider (same prompt, same number and script checks) with the real deal context.
// Also times Bulbul's first audio. Prints a summary and writes every result to bench/results/.
//   npm run llm:bench -- [rounds] [model ...]
// Keys come from call-server/.env and are never printed.

import { mkdirSync, writeFileSync } from "node:fs";
import { dealContext } from "@/lib/deal/context";
import { createDeal, processTurn } from "@/lib/deal/engine";
import { inScript } from "@/lib/deal/ground";
import type { Action, DealState, Extraction, Party } from "@/lib/deal/types";
import { LlmProvider } from "@/lib/providers/llm";
import { parseModel } from "../src/call/race.js";
import { BENCH_TURNS, type BenchTurn, type ExpectedItem } from "../bench/turns.js";
import { loadEnvFile, setting } from "../src/config.js";
import { silentLog } from "../src/log.js";
import { SarvamTtsStream } from "../src/sarvam/tts.js";

loadEnvFile();
// Each model uses its own provider's key (gemini-…, groq:…, cerebras:…, openai:…, anthropic:…).
const KEY_FOR: Record<string, string> = { gemini: "GEMINI_API_KEY", anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY" };
const args = process.argv.slice(2);
const rounds = Number(args[0]) || 2;
const MODELS = args.slice(1).length ? args.slice(1) : ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.5-flash-lite", "gemini-flash-lite-latest", "gemini-2.5-flash"];
/** Speech-to-text, measured on a real phone on 8 Dec 2026: end of speech → final transcript. */
const STT_MS = 950;

// ---- The context each turn is heard in, built by replaying the known answers ------------------

function contexts(turns: BenchTurn[]): Map<string, string> {
  const out = new Map<string, string>();
  let deal: DealState = createDeal();
  let group = "";
  const asked: Record<Party, Action | null> = { seller: null, buyer: null };
  turns.forEach((turn, i) => {
    if (turn.group !== group) {
      group = turn.group;
      deal = createDeal();
      asked.seller = asked.buyer = null;
    }
    out.set(turn.id, dealContext(deal, turn.side, asked[turn.side]));
    if (!turn.replay) return;
    const result = processTurn(deal, { id: `r${i}`, party: turn.side, at: i, extraction: turn.replay });
    deal = result.state;
    for (const party of ["seller", "buyer"] as Party[]) {
      const question = result.actions.filter((a) => a.to === party && (a.type.startsWith("ask_") || a.type === "read_back")).at(-1);
      if (question) asked[party] = question;
      else if (party === turn.side) asked[party] = null;
    }
  });
  return out;
}

// ---- Is the answer right? ---------------------------------------------------------------------

const FIELDS: (keyof ExpectedItem)[] = ["product_code", "size_mm", "quantity", "quantity_unit", "price", "price_unit"];

/** Every expected figure is found on some extracted item, and nothing expected empty was filled. */
function figuresRight(turn: BenchTurn, got: Extraction): boolean | null {
  if (!turn.expected) return null;
  const items = got.items;
  const itemsOk = turn.expected.items.every((want) => {
    const candidates = items.filter((i) => (want.size_mm == null || i.size_mm === want.size_mm) && (want.price == null || i.price === want.price) && (want.quantity == null || i.quantity === want.quantity));
    return candidates.some((i) => FIELDS.every((f) => want[f] === undefined || (want[f] === null ? i[f] == null || f === "product_code" || f === "size_mm" : i[f] === want[f])));
  });
  const termsOk = Object.entries(turn.expected.terms).every(([k, v]) => got.terms[k as keyof Extraction["terms"]] === v);
  // A turn with no figures must not invent any.
  const noInvented = turn.expected.items.length > 0 || items.every((i) => i.price === null && i.quantity === null);
  return itemsOk && termsOk && noInvented;
}

interface Run {
  model: string;
  turn: string;
  round: number;
  ms: number;
  ok: boolean;
  error?: string;
  figuresRight: boolean | null;
  rightScript: boolean | null;
  numbersChecked: boolean | null;
  intent?: string;
  translation?: string;
}

const pct = (values: number[], p: number) => {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};

async function main() {
  const ctx = contexts(BENCH_TURNS);
  const providers = new Map(MODELS.map((spec) => {
    const choice = parseModel(spec);
    const keyName = choice.keyName ?? KEY_FOR[choice.provider];
    const apiKey = setting(keyName);
    if (!apiKey) {
      console.error(`${keyName} is not set in call-server/.env (needed for ${spec})`);
      process.exit(1);
    }
    return [spec, new LlmProvider({ provider: choice.provider, apiKey, model: choice.model, ...(choice.baseUrl ? { baseUrl: choice.baseUrl } : {}) })];
  }));

  // One untimed call per model: the provider learns which request shape the model accepts.
  for (const model of MODELS) {
    const t = BENCH_TURNS[0];
    await providers.get(model)!.extract({ text: t.text, party: t.side, from: t.from, to: t.to, context: ctx.get(t.id)! }).catch(() => null);
  }

  const runs: Run[] = [];
  const started = new Date();
  for (let round = 1; round <= rounds; round++) {
    for (const turn of BENCH_TURNS) {
      // Models take turns on each line, so a slow minute at Google hits them all alike.
      for (const model of MODELS) {
        const begin = performance.now();
        try {
          const got = await providers.get(model)!.extract({ text: turn.text, party: turn.side, from: turn.from, to: turn.to, context: ctx.get(turn.id)! });
          runs.push({
            model, turn: turn.id, round, ms: Math.round(performance.now() - begin), ok: true,
            figuresRight: figuresRight(turn, got), rightScript: inScript(got.translation, turn.to),
            numbersChecked: got.numbers === "checked", intent: got.intent, translation: got.translation,
          });
        } catch (error) {
          runs.push({ model, turn: turn.id, round, ms: Math.round(performance.now() - begin), ok: false, error: String((error as Error).message ?? error), figuresRight: null, rightScript: null, numbersChecked: null });
        }
        process.stdout.write(".");
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
  }
  process.stdout.write("\n");

  // Bulbul's first audio for each translation, on a kept-open connection, as on a call.
  const ttsFirst: number[] = [];
  const sarvamKey = setting("SARVAM_API_KEY");
  if (sarvamKey) {
    const voices = { "hi-IN": new SarvamTtsStream(sarvamKey, "hi-IN", silentLog), "bn-IN": new SarvamTtsStream(sarvamKey, "bn-IN", silentLog) };
    for (const turn of BENCH_TURNS) {
      const text = runs.find((r) => r.turn === turn.id && r.ok)?.translation ?? turn.text;
      const voice = voices[turn.to as "hi-IN" | "bn-IN"];
      const begin = performance.now();
      let first = 0;
      await voice.speak(text, () => { if (!first) first = performance.now() - begin; }).catch(() => {});
      if (first) ttsFirst.push(Math.round(first));
    }
    voices["hi-IN"].close();
    voices["bn-IN"].close();
  }
  const tts50 = pct(ttsFirst, 50);

  const summary = MODELS.map((model) => {
    const mine = runs.filter((r) => r.model === model);
    const okMs = mine.filter((r) => r.ok).map((r) => r.ms);
    // A failed turn counts as the 6 s deadline in the turn time.
    const turnMs = mine.map((r) => STT_MS + (r.ok ? r.ms : 6000) + (Number.isFinite(tts50) ? tts50 : 250));
    const judged = mine.filter((r) => r.figuresRight !== null);
    return {
      model,
      runs: mine.length,
      failures: mine.filter((r) => !r.ok).length,
      over2500: okMs.filter((ms) => ms > 2500).length,
      llm_p50: pct(okMs, 50),
      llm_p90: pct(okMs, 90),
      llm_max: Math.max(...okMs),
      turn_p90: pct(turnMs, 90),
      figuresRight: `${judged.filter((r) => r.figuresRight).length}/${judged.length}`,
      wrongScript: mine.filter((r) => r.rightScript === false).length,
      numbersCorrected: mine.filter((r) => r.numbersChecked === false).length,
    };
  });

  console.log(`\nStarted ${started.toISOString()} · ${rounds} round(s) × ${BENCH_TURNS.length} turns per model`);
  console.log(`Turn time = speech-to-text ${STT_MS} ms (real phone) + interpreter + Bulbul first audio ${tts50} ms (median of ${ttsFirst.length})`);
  console.table(summary);

  mkdirSync(new URL("../bench/results/", import.meta.url), { recursive: true });
  const file = new URL(`../bench/results/${started.toISOString().replace(/[:.]/g, "-")}.json`, import.meta.url);
  writeFileSync(file, JSON.stringify({ started, rounds, sttMs: STT_MS, ttsFirst, summary, runs }, null, 1));
  console.log(`Results: ${file.pathname}`);
}

void main();
