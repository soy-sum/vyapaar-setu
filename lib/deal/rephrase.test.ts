// 13 Dec: a question asked again is never repeated word for word.
import { describe, expect, it } from "vitest";
import { LANGUAGES } from "@/lib/languages";
import { SETU_LINES } from "@/lib/i18n/setu-lines";
import { createDeal, processTurn, requestClose } from "./engine";
import { renderAction } from "./lines";
import { phoneRules } from "./state";
import type { Action, DealState, ExtractedItem, Extraction, Party } from "./types";

const NO = { credit_days: null, freight_paid_by: null, delivery_days: null, gst: null, payment_terms: null, delivery_place: null };
const item = (over: Partial<ExtractedItem>): ExtractedItem => ({ product_code: null, size_mm: null, quantity: null, quantity_unit: null, price: null, price_unit: null, raw_number_text: "", ...over });
let n = 0;
const say = (state: DealState, party: Party, over: Omit<Partial<Extraction>, "terms"> & { terms?: Partial<Extraction["terms"]> }) =>
  processTurn(state, { id: `t${++n}`, party, at: n, extraction: { transcript_clean: "", translation: "T", translation_english: "", intent: "offer", items: [], llm_confidence: 0.95, notes: "", numbers: "checked", ...over, terms: { ...NO, ...over.terms } } as Extraction });
const questions = (actions: Action[]) => actions.filter((a) => a.type.startsWith("ask_"));

describe("a question asked again is put in other words", () => {
  it("per box or per kg: the second ask differs, in every language, and still names the price", () => {
    let s = say(createDeal(), "buyer", { intent: "request", items: [item({ product_code: "E6013", size_mm: 2.5, quantity: 50, quantity_unit: "box" })] }).state;
    const first = say(s, "seller", { items: [item({ product_code: "E6013", size_mm: 2.5, price: 1480 })] });
    const second = say(first.state, "seller", { intent: "smalltalk" });
    const [a1] = questions(first.actions);
    const [a2] = questions(second.actions);
    expect([a1, a2].map((a) => (a as { attempt?: number }).attempt)).toEqual([1, 2]);
    for (const { code } of LANGUAGES) {
      const one = renderAction(first.state, a1, code);
      const two = renderAction(second.state, a2, code);
      expect(two, code).not.toBe(one);
      expect(two, code).toMatch(/1,?480/);
    }
  });

  it("a missing term at the close is asked in other words the second time (GST on a phone call)", () => {
    let s: DealState = { ...createDeal(), rules: phoneRules({ freightPaidBy: "buyer", deliveryPlace: "Kolkata" }) };
    s = say(s, "seller", { items: [item({ product_code: "E6013", size_mm: 2.5, quantity: 50, quantity_unit: "box", price: 1480, price_unit: "per_box" })], terms: { payment_terms: "advance", delivery_days: 7 } }).state;
    const close = requestClose(s, "buyer");
    const again = say(close.state, "seller", { intent: "smalltalk" });
    const [q1] = questions(close.actions);
    const [q2] = questions(again.actions);
    expect(renderAction(close.state, q1, "hi-IN")).toBe("GST अलग या शामिल?");
    expect(renderAction(again.state, q2, "hi-IN")).toBe("GST दाम के ऊपर से लगेगा, या दाम में पहले से शामिल है?");
  });

  it("every second wording exists in all six languages, with the first wording's placeholders", () => {
    const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((p) => p !== "options").sort();
    for (const { code } of LANGUAGES) {
      const t = SETU_LINES[code];
      for (const [key, text] of Object.entries(t.again)) {
        const firstText = t[key as keyof typeof t] as string;
        expect(text, `${code} ${key}`).not.toBe(firstText);
        expect(placeholders(text), `${code} ${key}`).toEqual(placeholders(firstText).filter((p) => p !== "options"));
      }
    }
  });
});
