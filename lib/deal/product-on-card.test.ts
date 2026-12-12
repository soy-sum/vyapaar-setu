// 13 Dec, agreed with the seller: on phone calls an unmatched product does not stop the call
// (it waits on her card), and a unit still unclear after two asks is passed on as said.
import { describe, expect, it } from "vitest";
import { buildCard } from "./card";
import { createDeal, pickProduct, processTurn, requestClose } from "./engine";
import { renderAction } from "./lines";
import { missingFields, phoneRules } from "./state";
import type { Action, DealState, ExtractedItem, Extraction, Party } from "./types";

const NO = { credit_days: null, freight_paid_by: null, delivery_days: null, gst: null, payment_terms: null, delivery_place: null };
const item = (over: Partial<ExtractedItem>): ExtractedItem => ({ product_code: null, size_mm: null, quantity: null, quantity_unit: null, price: null, price_unit: null, raw_number_text: "", ...over });
let n = 0;
function say(state: DealState, party: Party, over: Omit<Partial<Extraction>, "terms"> & { terms?: Partial<Extraction["terms"]> }) {
  return processTurn(state, { id: `t${++n}`, party, at: n, extraction: { transcript_clean: "", translation: `T${n}`, translation_english: "", intent: "offer", items: [], llm_confidence: 0.95, notes: "", numbers: "checked", ...over, terms: { ...NO, ...over.terms } } as Extraction });
}
const phone = (): DealState => ({ ...createDeal(), rules: phoneRules({ freightPaidBy: "buyer", deliveryPlace: "Kolkata" }) });
const delivered = (actions: Action[], to: Party) => actions.filter((a): a is Extract<Action, { type: "deliver" }> => a.type === "deliver" && a.to === to);

describe("an unmatched product waits on the card; the call goes on", () => {
  it("'Ador 116 per kg' reaches the buyer at once; the line is marked for the seller to pick", () => {
    const r = say(phone(), "seller", { items: [item({ product_code: "Ador", price: 116, price_unit: "per_kg" })] });
    expect(delivered(r.actions, "buyer")).toHaveLength(1);
    expect(r.actions.some((a) => a.type.startsWith("ask_"))).toBe(false);
    expect(r.state.lines[0]).toMatchObject({ product: "Ador", unmatched: true, price: { value: { amount: 116, unit: "per_kg" } } });
    const card = buildCard(r.state, { choices: [{ product: "E6013", sizeMm: 2.5, label: "E6013 2.5 mm" }] });
    expect(card.items[0]).toMatchObject({ label: "Ador", unmatched: true });
    expect(card.stillToAgree.find((m) => m.key.endsWith(":product"))).toMatchObject({ ask: "seller" });
  });

  it("a catalogue product said without its size is matched by the seller's pick, and her floor is then checked", () => {
    let s = say(phone(), "seller", { items: [item({ product_code: "E6013", quantity: 50, quantity_unit: "box", price: 1300, price_unit: "per_box" })] }).state;
    expect(s.lines[0]).toMatchObject({ product: "E6013", sizeMm: null, unmatched: true });
    const picked = pickProduct(s, s.lines[0].id, { product: "E6013", sizeMm: 2.5 });
    expect(picked.state.lines[0]).toMatchObject({ sizeMm: 2.5, unmatched: false });
    expect(picked.actions).toEqual([expect.objectContaining({ type: "floor_nudge", to: "seller", silent: true, offer: 1300 })]);
    s = picked.state;
    expect(missingFields(s).some((m) => "lineId" in m)).toBe(false);
  });

  it("the read-back waits for the pick; at the close Setu asks the seller in plain words, and her pick starts the read-back", () => {
    let s = say(phone(), "seller", { items: [item({ product_code: "Ador", quantity: 10, quantity_unit: "kg", price: 116, price_unit: "per_kg" })], terms: { gst: "extra", payment_terms: "advance", delivery_days: 7 } }).state;
    const close = requestClose(s, "buyer");
    const ask = close.actions.find((a) => a.type === "ask_missing")!;
    expect(ask).toMatchObject({ to: "seller", missing: { field: "product" } });
    expect(renderAction(close.state, ask, "hi-IN")).toBe('"Ador" कौन सा प्रोडक्ट है? स्क्रीन पर चुनिए, या प्रोडक्ट और साइज़ बताइए।');
    s = close.state;
    const kept = pickProduct(s, s.lines[0].id, { keep: true });
    expect(kept.state.lines[0]).toMatchObject({ product: "Ador", custom: true, unmatched: false });
    expect(kept.state.phase).toBe("awaiting_confirmation");
    expect(kept.actions.some((a) => a.type === "read_back")).toBe(true);
  });

  it("said by voice at the close, the product replaces the words as said", () => {
    let s = say(phone(), "seller", { items: [item({ product_code: "Ador", quantity: 10, quantity_unit: "box", price: 1480, price_unit: "per_box" })] }).state;
    s = requestClose(s, "seller").state;
    s = say(s, "seller", { intent: "clarification_answer", items: [item({ product_code: "E6013", size_mm: 2.5 })] }).state;
    expect(s.lines).toHaveLength(1);
    expect(s.lines[0]).toMatchObject({ product: "E6013", sizeMm: 2.5, unmatched: false });
  });

  it("the browser demo keeps asking which product (its rules are unchanged)", () => {
    const r = say(createDeal(), "seller", { items: [item({ product_code: "Ador", price: 116, price_unit: "per_kg" })] });
    expect(r.actions.some((a) => a.type === "ask_which_item")).toBe(true);
    expect(delivered(r.actions, "buyer")).toHaveLength(0);
  });
});

describe("a unit still unclear after two asks is passed on as said", () => {
  const goods = () => say(phone(), "buyer", { intent: "request", items: [item({ product_code: "E6013", size_mm: 2.5, quantity: 50, quantity_unit: "box" })] }).state;

  it("asked twice, then the held price reaches the buyer; the card keeps it unclear for the read-back", () => {
    let r = say(goods(), "seller", { translation: "दाम 1480।", items: [item({ product_code: "E6013", size_mm: 2.5, price: 1480 })] });
    expect(r.actions.map((a) => a.type)).toEqual(["ask_price_unit"]);
    // Plain talk still goes across while the price waits; Setu asks a second time.
    r = say(r.state, "seller", { intent: "smalltalk", translation: "अरे वही पुराना।" });
    expect(r.actions.map((a) => a.type)).toEqual(["deliver", "ask_price_unit"]);
    r = say(r.state, "seller", { intent: "smalltalk", translation: "बस बात पहुँचाइए।" });
    expect(delivered(r.actions, "buyer").map((a) => a.translation)).toEqual(["दाम 1480।", "बस बात पहुँचाइए।"]);
    expect(r.state.pending).toEqual([]);
    expect(r.state.lines[0].price).toMatchObject({ value: { amount: 1480, unit: null }, status: "needs_clarification" });
    expect(missingFields(r.state)).toContainEqual({ lineId: r.state.lines[0].id, field: "price" });
  });

  it("words whose figures had to be corrected are never passed on as said", () => {
    let r = say(goods(), "seller", { translation: "दाम 1840।", numbers: "corrected", items: [item({ product_code: "E6013", size_mm: 2.5, price: 1480 })] });
    r = say(r.state, "seller", { intent: "smalltalk", translation: "x" });
    r = say(r.state, "seller", { intent: "smalltalk", translation: "y" });
    expect(delivered(r.actions, "buyer").map((a) => a.translation)).toEqual(["y"]);
  });
});
