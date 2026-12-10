// The live quotation card (SPEC-phone-calls 14.6), built from the deal state only.
import { describe, expect, it } from "vitest";
import { buildCard, cardEvents, floorGapText } from "./card";
import { createDeal, processTurn, requestClose } from "./engine";
import { phoneRules } from "./state";
import type { DealState, ExtractedItem, Extraction, Party } from "./types";

const NO_TERMS = { credit_days: null, freight_paid_by: null, delivery_days: null, gst: null, payment_terms: null, delivery_place: null };
const item = (over: Partial<ExtractedItem>): ExtractedItem => ({
  product_code: null, size_mm: null, quantity: null, quantity_unit: null, price: null, price_unit: null, raw_number_text: "", ...over,
});
let turnNo = 0;
function say(state: DealState, party: Party, over: Omit<Partial<Extraction>, "terms"> & { terms?: Partial<Extraction["terms"]> }) {
  const extraction: Extraction = {
    transcript_clean: "", translation: "T", translation_english: "", intent: "offer", items: [], llm_confidence: 0.95, notes: "", numbers: "checked",
    ...over, terms: { ...NO_TERMS, ...over.terms },
  };
  return processTurn(state, { id: `t${++turnNo}`, party, at: turnNo, extraction });
}

function goods(): DealState {
  let state: DealState = { ...createDeal(), rules: phoneRules({ freightPaidBy: "buyer", deliveryPlace: "Kolkata" }) };
  state = say(state, "buyer", { intent: "request", items: [item({ product_code: "E6013", size_mm: 2.5, quantity: 50, quantity_unit: "box" })] }).state;
  state = say(state, "seller", { items: [item({ product_code: "E6013", size_mm: 2.5, price: 1480, price_unit: "per_box" })] }).state;
  return state;
}

function readyToClose(): DealState {
  let state = goods();
  state = say(state, "seller", { terms: { gst: "extra", payment_terms: "advance", delivery_days: 7 } }).state;
  return requestClose(state, "buyer").state;
}

describe("live quotation card", () => {
  it("shows items with their amount, what is still to agree, and who is asked", () => {
    const card = buildCard(goods(), { gstType: "igst", validityDays: 7 });
    expect(card.status).toBe("drafting");
    expect(card.items).toEqual([expect.objectContaining({ label: "E6013 2.5 mm", amount: 74000, quantity: expect.objectContaining({ text: "50 box" }), rate: expect.objectContaining({ state: "confirming" }) })]);
    expect(card.stillToAgree.map((m) => [m.key, m.ask])).toEqual([["gst", "seller"], ["paymentTerms", "seller"], ["deliveryDays", "seller"]]);
    expect(card.terms.validityDays).toBe(7);
    expect(card.totals).toMatchObject({ subtotal: 74000, gstType: "igst", gstRate: 18 });
  });

  it("during the read-back shows the two answer slots; defaults are filled in", () => {
    const card = buildCard(readyToClose());
    expect(card.status).toBe("reading_back");
    expect(card.readBack).toEqual({ seller: null, buyer: null });
    expect(card.stillToAgree).toEqual([]);
    expect(card.terms.delivery.text).toBe("Delivery in 7 days, Kolkata");
    expect(card.terms.freight.text).toMatch(/buyer/i);
    expect(card.terms.payment.text).toMatch(/advance/i);
  });

  it("a yes fills its slot; both yeses confirm every figure", () => {
    let state = readyToClose();
    state = say(state, "seller", { intent: "confirm_yes" }).state;
    expect(buildCard(state).readBack).toEqual({ seller: true, buyer: null });
    state = say(state, "buyer", { intent: "confirm_yes" }).state;
    const card = buildCard(state);
    expect(card.status).toBe("agreed_on_call");
    expect(card.items[0].rate.state).toBe("confirmed");
    expect(card.readBack).toEqual({ seller: true, buyer: true });
  });

  it("a no shows in that side's slot until the next read-back", () => {
    let state = readyToClose();
    state = say(state, "buyer", { intent: "confirm_no" }).state;
    expect(buildCard(state, { readBackNo: "buyer" }).readBack).toEqual({ seller: null, buyer: false });
  });

  it("a changed rate keeps the old one and who changed it", () => {
    let state = goods();
    state = say(state, "seller", { items: [item({ product_code: "E6013", size_mm: 2.5, price: 1450, price_unit: "per_box" })] }).state;
    expect(buildCard(state).items[0].rate).toMatchObject({ text: "₹1,450 per box", changed: { from: "₹1,480 per box", by: "seller" } });
  });

  it("the private strip has the gap to the floor and the last rate; nothing else carries a floor", () => {
    const card = buildCard(goods(), { lastRates: { "E6013-2.5": { amount: 1500, unit: "per_box" } } });
    const line = card.private.lines[0];
    expect(line.aboveFloor).toBe(1480 - line.floor!);
    expect(floorGapText(30)).toBe("₹30 above your floor");
    expect(floorGapText(-20)).toBe("₹20 below your floor");
    const { private: _private, ...rest } = card;
    expect(JSON.stringify(rest)).not.toContain(String(line.floor));
  });

  it("events: read-back started, answers, figures confirmed, status changed", () => {
    let state = readyToClose();
    const reading = buildCard(state);
    expect(cardEvents(buildCard(goods()), reading)).toEqual(expect.arrayContaining([{ kind: "read_back_started" }, { kind: "status_changed", status: "reading_back" }, { kind: "still_to_agree", count: 0 }]));
    state = say(state, "seller", { intent: "confirm_yes" }).state;
    const sellerYes = buildCard(state);
    expect(cardEvents(reading, sellerYes)).toEqual([{ kind: "answer", party: "seller", yes: true }]);
    state = say(state, "buyer", { intent: "confirm_yes" }).state;
    const events = cardEvents(sellerYes, buildCard(state));
    expect(events).toEqual(expect.arrayContaining([{ kind: "answer", party: "buyer", yes: true }, { kind: "status_changed", status: "agreed_on_call" }, { kind: "figure_confirmed", what: "E6013 2.5 mm rate" }]));
  });
});
