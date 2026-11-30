import { describe, expect, it } from "vitest";
import { floorInputs, readFloors } from "@/lib/floor-settings";
import { dealContext } from "./context";
import { createDeal, processTurn } from "./engine";
import { parseExtraction } from "./extraction";
import { buyerOffers, hasNumbers } from "./offers";
import type { Action, DealState, Party } from "./types";

const FLOORS = { "E6013-2.5": { per_kg: 145 } };

function call(start: DealState) {
  let state = start;
  let turn = 0;
  let actions: Action[] = [];
  const say = (party: Party) => (intent: string, price: number | null) => {
    const items = price === null ? [] : [{ product_code: "E6013", size_mm: 2.5, price, price_unit: "per_kg", raw_number_text: "" }];
    const extraction = parseExtraction({ intent, llm_confidence: 1, translation: "ok", items });
    ({ state, actions } = processTurn(state, { id: `t${++turn}`, party, at: 0, extraction }));
  };
  return { seller: say("seller"), buyer: say("buyer"), get state() { return state; }, get actions() { return actions; } };
}

describe("the buyer's offer tile", () => {
  it("shows the offer, the seller's own price and the floor the seller set", () => {
    const c = call({ ...createDeal(), floors: FLOORS });
    c.seller("offer", 150);
    expect(buyerOffers(c.state)).toEqual([]);
    c.buyer("counter_offer", 140);
    expect(buyerOffers(c.state)).toMatchObject([{ price: { amount: 140 }, sellerPrice: { amount: 150 }, floor: { amount: 145, unit: "per_kg" } }]);
    expect(c.actions).toContainEqual(expect.objectContaining({ type: "floor_nudge", to: "seller", silent: true, floor: 145 }));
  });

  it("has no floor warning at or above the floor, or with the catalogue's floor", () => {
    const own = call({ ...createDeal(), floors: FLOORS });
    own.buyer("offer", 145);
    expect(buyerOffers(own.state)[0].floor).toBeNull();
    const standard = call(createDeal());
    standard.buyer("offer", 140);
    expect(buyerOffers(standard.state)[0].floor).toBeNull();
  });

  it("goes when the seller names a price, and a new offer is a new tile", () => {
    const c = call(createDeal());
    c.buyer("offer", 140);
    const first = buyerOffers(c.state)[0].key;
    c.buyer("counter_offer", 142);
    expect(buyerOffers(c.state)[0].key).not.toBe(first);
    c.seller("counter_offer", 148);
    expect(buyerOffers(c.state)).toEqual([]);
  });

  it("a tapped Accept keeps the price and tells only the buyer, without the floor", () => {
    const c = call({ ...createDeal(), floors: FLOORS });
    c.buyer("offer", 140);
    c.seller("accept", null);
    expect(c.state.lines[0].price.value).toEqual({ amount: 140, unit: "per_kg" });
    expect(c.actions).toEqual([{ type: "deliver", to: "buyer", translation: "ok" }]);
  });

  it("the interpreter never sees the floor", () => {
    const c = call({ ...createDeal(), floors: FLOORS });
    c.buyer("offer", 140);
    expect(dealContext(c.state, "seller", null)).not.toContain("145");
  });
});

it("asks to confirm only turns with numbers that count", () => {
  const turn = (data: object) => hasNumbers(parseExtraction({ intent: "offer", llm_confidence: 1, ...data }));
  const item = { product_code: "E6013", size_mm: 2.5, quantity: null, price: null };
  expect(turn({ items: [{ ...item, price: 150 }] })).toBe(true);
  expect(turn({ items: [{ ...item, quantity: 300 }] })).toBe(true);
  expect(turn({ terms: { credit_days: 30 } })).toBe(true);
  expect(turn({ items: [item] })).toBe(false);
  expect(turn({ intent: "confirm_yes" })).toBe(false);
  expect(turn({ intent: "reject", items: [{ ...item, price: 150 }] })).toBe(false);
  expect(turn({ llm_confidence: 0.3, items: [{ ...item, price: 150 }] })).toBe(false);
});

it("keeps only real prices from the settings form", () => {
  expect(readFloors({ "E6013-2.5|per_kg": "145", "E6013-2.5|per_box": "", "E6013-3.15|per_kg": "-2", "E7018-3.15|per_box": "abc", "other|per_kg": "9" })).toEqual(FLOORS);
  expect(floorInputs(FLOORS)).toEqual({ "E6013-2.5|per_kg": "145" });
});
