// The 20 turns the interpreter is benchmarked on (SPEC-phone-calls 14.9, M6.0).
// - 9 from the browser demo's scripted deal (lib/sample-deal/script.ts), with known answers
// - 6 from the demo deal run through Gemini on 7 Dec 2026, with the answers written down here
// - 5 real phone transcripts (Sarvam, 8 kHz) from the calls of 8–9 Dec 2026; no known answer,
//   so only speed, failures and script are checked for them
//
// A known answer lists only what must be right: figures that should be empty are given as null.

import type { Extraction, Party } from "@/lib/deal/types";
import type { LanguageCode } from "@/lib/languages";
import { SAMPLE_SCRIPT } from "@/lib/sample-deal/script";

export interface ExpectedItem {
  product_code?: string | null;
  size_mm?: number | null;
  quantity?: number | null;
  quantity_unit?: string | null;
  price?: number | null;
  price_unit?: string | null;
}

export interface BenchTurn {
  id: string;
  /** Turns in the same group follow one another, so the deal context builds up. */
  group: "sample" | "demo" | "real";
  side: Party;
  from: LanguageCode;
  to: LanguageCode;
  text: string;
  /** The extraction the engine is replayed with to build the context for later turns. */
  replay?: Extraction;
  expected?: { items: ExpectedItem[]; terms: Partial<Extraction["terms"]> };
}

const LANG: Record<Party, LanguageCode> = { seller: "hi-IN", buyer: "bn-IN" };
const other = (side: Party): Party => (side === "seller" ? "buyer" : "seller");

const NO_TERMS = { credit_days: null, freight_paid_by: null, delivery_days: null, gst: null, payment_terms: null, delivery_place: null } as const;

function extraction(text: string, over: Partial<Extraction>): Extraction {
  return {
    transcript_clean: text, translation: "", translation_english: "", intent: "offer", items: [],
    terms: { ...NO_TERMS }, llm_confidence: 0.95, notes: "", numbers: "checked", ...over,
  };
}

const item = (over: Partial<Extraction["items"][number]>): Extraction["items"][number] => ({
  product_code: null, size_mm: null, quantity: null, quantity_unit: null, price: null, price_unit: null, raw_number_text: "", ...over,
});

/** What must be right, from a known extraction: its figures and terms (units it leaves empty must stay empty). */
function expectedFrom(e: Extraction): BenchTurn["expected"] {
  return {
    items: e.items.map((i) => ({ product_code: i.product_code, size_mm: i.size_mm, quantity: i.quantity, quantity_unit: i.quantity_unit, price: i.price, price_unit: i.price_unit })),
    terms: Object.fromEntries(Object.entries(e.terms).filter(([, v]) => v !== null)),
  };
}

const sample: BenchTurn[] = SAMPLE_SCRIPT.flatMap((step) =>
  step.kind === "turn"
    ? [{ id: `sample-${step.id}`, group: "sample" as const, side: step.side, from: step.lang, to: LANG[other(step.side)], text: step.spokenText, replay: step.extraction, expected: expectedFrom(step.extraction) }]
    : [],
);

const demoLines: [Party, string, Partial<Extraction>][] = [
  ["buyer", "৬০১৩ ইলেকট্রোড, আড়াই মিলিমিটার, পঞ্চাশ বাক্স লাগবে। রেট কত?", { intent: "request", items: [item({ product_code: "E6013", size_mm: 2.5, quantity: 50, quantity_unit: "box" })] }],
  ["seller", "रेट चौदह सौ अस्सी।", { intent: "offer", items: [item({ price: 1480 })] }],
  ["seller", "प्रति बॉक्स।", { intent: "clarification_answer", items: [item({ price_unit: "per_box" })] }],
  ["buyer", "চোদ্দশো টাকা করে দিন, আর তিরিশ দিনের ক্রেডিট লাগবে।", { intent: "counter_offer", items: [item({ price: 1400 })], terms: { ...NO_TERMS, credit_days: 30 } }],
  ["seller", "चौदह सौ अस्सी फाइनल है। भाड़ा आपका, डिलीवरी सात दिन में।", { intent: "counter_offer", items: [item({ price: 1480 })], terms: { ...NO_TERMS, freight_paid_by: "buyer", delivery_days: 7 } }],
  ["buyer", "ঠিক আছে, ডিল ফাইনাল করুন।", { intent: "close" }],
];

const demo: BenchTurn[] = demoLines.map(([side, text, over], i) => {
  const replay = extraction(text, over);
  // The unit question is answered on the next turn, so the bare price keeps an empty unit.
  return { id: `demo-${i + 1}`, group: "demo", side, from: LANG[side], to: LANG[other(side)], text, replay, expected: expectedFrom(replay) };
});

const realLines: [Party, string][] = [
  ["seller", "नमस्ते राम जी, मैं सौम्या बोल रही हूँ। मुझे पता चला कि आप इलेक्ट्रोड्स की तलाश में थे। हमारे यहाँ अच्छी क्वालिटी के बनते हैं।"],
  ["buyer", "ভালো আছি, আমি তো মোর ডিটেইলস জানি।"],
  ["buyer", "ভালো, আমি তো নো ডিটেইলস চাই।"],
  ["seller", "कितनी बार बोल रही हूँ?"],
  ["seller", "ठीक है बाबा।"],
];

const real: BenchTurn[] = realLines.map(([side, text], i) => ({ id: `real-${i + 1}`, group: "real", side, from: LANG[side], to: LANG[other(side)], text }));

export const BENCH_TURNS: BenchTurn[] = [...sample, ...demo, ...real];
