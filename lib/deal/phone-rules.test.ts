// Phone-call rules (SPEC-phone-calls 14.5). The browser demo's own rules are covered by the
// other engine tests, which must keep passing unchanged.
import { describe, expect, it } from "vitest";
import { createDeal, processTurn, requestClose, skipTerm } from "./engine";
import { groundExtraction } from "./ground";
import { renderAction, renderReadBack } from "./lines";
import { computeTotals } from "./pricing";
import { changedFigures, creditDaysOf, missingFields, phoneRules } from "./state";
import type { Action, DealState, ExtractedItem, Extraction, Party } from "./types";

const NO_TERMS = { credit_days: null, freight_paid_by: null, delivery_days: null, gst: null, payment_terms: null, delivery_place: null };
const item = (over: Partial<ExtractedItem>): ExtractedItem => ({
  product_code: null, size_mm: null, quantity: null, quantity_unit: null, price: null, price_unit: null, raw_number_text: "", ...over,
});
function extraction(over: Omit<Partial<Extraction>, "terms"> & { terms?: Partial<Extraction["terms"]> }): Extraction {
  return {
    transcript_clean: "", translation: "T", translation_english: "", intent: "offer", items: [], llm_confidence: 0.95, notes: "", numbers: "checked",
    ...over, terms: { ...NO_TERMS, ...over.terms },
  };
}

let turnNo = 0;
function say(state: DealState, party: Party, over: Parameters<typeof extraction>[0]) {
  return processTurn(state, { id: `t${++turnNo}`, party, at: turnNo, extraction: extraction(over) });
}

/** A phone deal with the goods and rate agreed: 50 boxes of E6013 2.5 mm at ₹1,480 per box. */
function agreedGoods(defaults = { freightPaidBy: "buyer" as const, deliveryPlace: "Kolkata" }): DealState {
  let state: DealState = { ...createDeal(), rules: phoneRules(defaults) };
  state = say(state, "buyer", { intent: "request", items: [item({ product_code: "E6013", size_mm: 2.5, quantity: 50, quantity_unit: "box" })] }).state;
  state = say(state, "seller", { items: [item({ product_code: "E6013", size_mm: 2.5, price: 1480, price_unit: "per_box" })] }).state;
  return state;
}

const asked = (actions: Action[]) => actions.filter((a) => a.type === "ask_missing").map((a) => [a.to, "missing" in a ? a.missing : null]);

describe("still to agree on a phone call", () => {
  it("requires GST, payment and delivery (days and place); freight is optional", () => {
    const state = agreedGoods({ freightPaidBy: "buyer", deliveryPlace: "" });
    expect(missingFields(state)).toEqual([{ term: "gst" }, { term: "paymentTerms" }, { term: "deliveryDays" }, { term: "deliveryPlace" }]);
  });

  it("days of credit settle payment on their own; 'on credit' still needs the days", () => {
    let state = agreedGoods();
    state = say(state, "seller", { terms: { credit_days: 30 } }).state;
    expect(missingFields(state)).not.toContainEqual({ term: "paymentTerms" });
    let other = agreedGoods();
    other = say(other, "seller", { terms: { payment_terms: "credit" } }).state;
    expect(missingFields(other)).toContainEqual({ term: "creditDays" });
  });

  it("asks the right person: GST, payment and delivery time the seller; the place the buyer", () => {
    // The buyer asks to close; the seller is asked about GST first.
    let result = say(agreedGoods({ freightPaidBy: "buyer", deliveryPlace: "" }), "buyer", { intent: "close" });
    expect(asked(result.actions)).toEqual([["seller", { term: "gst" }]]);
    expect(renderAction(result.state, result.actions.find((a) => a.type === "ask_missing")!, "hi-IN")).toBe("GST अलग या शामिल?");
    result = say(result.state, "seller", { intent: "clarification_answer", terms: { gst: "extra" } });
    expect(asked(result.actions)).toEqual([["seller", { term: "paymentTerms" }]]);
    expect(renderAction(result.state, result.actions.find((a) => a.type === "ask_missing")!, "hi-IN")).toMatch(/^पेमेंट कब तक\?/);
    result = say(result.state, "seller", { intent: "clarification_answer", terms: { payment_terms: "advance" } });
    expect(asked(result.actions)).toEqual([["seller", { term: "deliveryDays" }]]);
    result = say(result.state, "seller", { intent: "clarification_answer", terms: { delivery_days: 7 } });
    // No city on the buyer's profile: the buyer is asked where.
    expect(asked(result.actions)).toEqual([["buyer", { term: "deliveryPlace" }]]);
    expect(renderAction(result.state, result.actions.find((a) => a.type === "ask_missing")!, "bn-IN")).toBe("ডেলিভারি কোথায় হবে?");
  });

  it("fills freight and the buyer's city by default, and reads everything back, payment included", () => {
    let state = agreedGoods();
    state = say(state, "seller", { terms: { gst: "extra", payment_terms: "advance", delivery_days: 7 } }).state;
    const result = requestClose(state, "seller");
    expect(result.actions.map((a) => a.type)).toEqual(["read_back", "read_back"]);
    expect(result.state.terms.freightPaidBy.value).toBe("buyer");
    expect(result.state.terms.deliveryPlace.value).toBe("Kolkata");
    const hindi = renderReadBack(result.state, "hi-IN", "seller");
    expect(hindi).toContain("पेमेंट एडवांस");
    expect(hindi).toContain("डिलीवरी 7 दिन में, Kolkata");
    expect(hindi).toContain("GST 18% अलग");
    expect(renderReadBack(result.state, "bn-IN", "buyer")).toContain("ভাড়া আপনার দিক থেকে");
  });

  it("a place that was said wins over the default", () => {
    let state = agreedGoods();
    state = say(state, "buyer", { terms: { delivery_place: "Howrah" } }).state;
    state = say(state, "seller", { terms: { gst: "inclusive", credit_days: 30, delivery_days: 7 } }).state;
    expect(requestClose(state, "buyer").state.terms.deliveryPlace.value).toBe("Howrah");
  });

  it("the seller can skip a required term; then the read-back may start", () => {
    let state = agreedGoods();
    state = say(state, "seller", { terms: { payment_terms: "on_delivery", delivery_days: 7 } }).state;
    let result = requestClose(state, "seller");
    expect(asked(result.actions)).toEqual([["seller", { term: "gst" }]]);
    result = skipTerm(result.state, "gst");
    expect(result.actions.map((a) => a.type)).toEqual(["read_back", "read_back"]);
    expect(result.state.skipped).toEqual(["gst"]);
    // Only required terms, only on a phone call.
    expect(skipTerm(state, "freightPaidBy").state.skipped).toBeUndefined();
    expect(skipTerm(createDeal(), "gst").state.skipped).toBeUndefined();
  });

  it("never mutates its input", () => {
    const state = agreedGoods();
    const copy = structuredClone(state);
    skipTerm(state, "gst");
    requestClose(state, "seller");
    expect(state).toEqual(copy);
  });
});

describe("payment, GST and history", () => {
  it("payment terms give the bill's credit days: advance 0, on delivery the delivery days, credit its days", () => {
    const terms = (payment: string | null, credit: number | null, delivery: number | null) =>
      ({ terms: { paymentTerms: { value: payment }, creditDays: { value: credit }, deliveryDays: { value: delivery } } }) as unknown as DealState;
    expect(creditDaysOf(terms("advance", null, 7))).toBe(0);
    expect(creditDaysOf(terms("on_delivery", null, 7))).toBe(7);
    expect(creditDaysOf(terms("credit", 30, 7))).toBe(30);
    expect(creditDaysOf(terms(null, 45, 7))).toBe(45);
    expect(creditDaysOf(terms(null, null, 7))).toBeNull();
  });

  it("each product takes its own GST rate; without rates it is 18%", () => {
    const state = agreedGoods();
    expect(computeTotals(state)).toEqual({ subtotal: 74000, gst: 13320, total: 87320 });
    expect(computeTotals({ ...state, gstRates: { "E6013-2.5": 12 } })).toEqual({ subtotal: 74000, gst: 8880, total: 82880 });
  });

  it("keeps every figure that changed: old, new, who and when", () => {
    let state = agreedGoods();
    state = say(state, "buyer", { intent: "counter_offer", items: [item({ product_code: "E6013", size_mm: 2.5, price: 1400, price_unit: "per_box" })] }).state;
    const changes = changedFigures(state);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ from: { amount: 1480, unit: "per_box" }, to: { amount: 1400, unit: "per_box" }, by: "buyer" });
    expect(typeof changes[0].at).toBe("number");
  });
});

describe("delivery place is grounded", () => {
  const withPlace = (place: string) => extraction({ terms: { delivery_place: place } });
  it("is kept when it was said, in any spacing or case", () => {
    expect(groundExtraction(withPlace("Salt Lake"), "maal salt lake bhej dijiye").terms.delivery_place).toBe("Salt Lake");
    expect(groundExtraction(withPlace("কলকাতা"), "ডেলিভারি কলকাতায় চাই").terms.delivery_place).toBe("কলকাতা");
  });
  it("is dropped when the model supplied it", () => {
    expect(groundExtraction(withPlace("Kolkata"), "ডেলিভারি কলকাতায় চাই").terms.delivery_place).toBeNull();
    expect(groundExtraction(withPlace("Mumbai"), "सात दिन में भेज दीजिए").terms.delivery_place).toBeNull();
  });
});
