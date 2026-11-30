import { expect, it } from "vitest";
import { createDeal, processTurn } from "@/lib/deal/engine";
import { parseExtraction } from "@/lib/deal/extraction";
import { soFar } from "./so-far";
import { checkedNumbers } from "./call/number-check";

const turn = (party: "seller" | "buyer", items: object[], terms: object = {}, state = createDeal()) =>
  processTurn(state, { id: String(Math.random()), party, at: 0, extraction: parseExtraction({ intent: "offer", llm_confidence: 1, items, terms }) }).state;
const A = { product_code: "E6013", size_mm: 2.5 };
const B = { product_code: "E6013", size_mm: 3.15 };

it("shows the latest offer from each side", () => {
  let deal = turn("buyer", [{ ...B, quantity: 200, quantity_unit: "box" }]);
  deal = turn("seller", [{ ...B, price: 1450, price_unit: "per_box" }], {}, deal);
  deal = turn("buyer", [{ ...B, price: 1380, price_unit: "per_box" }], { credit_days: 45 }, deal);
  expect(soFar(deal)).toEqual({
    lines: [{ id: "line-1", label: "E6013 3.15 mm", quantity: { amount: 200, unit: "box" }, seller: { amount: 1450, unit: "per_box" }, buyer: { amount: 1380, unit: "per_box" } }],
    creditDays: 45,
  });
});

it("never shows floor prices, or anything the buyer has not heard", () => {
  const deal = turn("seller", [{ ...A, price: 1500, price_unit: "per_box" }, { ...B, price: 1450 }], { credit_days: 15 });
  expect(deal.held.seller).not.toBeNull();
  expect(soFar(deal)).toEqual({ lines: [], creditDays: null });
  expect(JSON.stringify(soFar(turn("buyer", [{ ...B, price: 1380, price_unit: "per_box" }])))).not.toMatch(/1400|1420|2280|floor/i);
});

it("only claims a check that passes", () => {
  const extraction = parseExtraction({ intent: "offer", llm_confidence: 1, translation: "E6013 3.15 mm 1380, 45 দিন", items: [{ ...B, price: 1380 }], terms: { credit_days: 45 } });
  expect(checkedNumbers(extraction, "E6013 3.15 का 1380, 45 दिन", "E6013 3.15 mm 1380, 45 দিন", "bn-IN")).toEqual(["₹1,380", "3.15 mm", "45 দিন"]);
  expect(checkedNumbers(extraction, "E6013 3.15 का 1390, 45 दिन", "E6013 3.15 mm 1380, 45 দিন", "bn-IN")).toBeUndefined();
  expect(checkedNumbers({ ...extraction, numbers: "corrected" }, "E6013 3.15 का 1380, 45 दिन", "E6013 3.15 mm 1380, 45 দিন", "bn-IN")).toBeUndefined();
  expect(checkedNumbers(extraction, "x", "no numbers", "bn-IN")).toBeUndefined();
});
