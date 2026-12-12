import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LANGUAGES } from "@/lib/languages";
import { createDeal, didntCatch, processTurn, requestClose } from "./engine";
import { parseExtraction } from "./extraction";
import { formatINR, formatNumber } from "./format";
import { renderAction, renderReadBack } from "./lines";
import { computeTotals, lineTotal } from "./pricing";
import { canApprove, missingFields, priceHistory } from "./state";
import type { Action, DealState, Party } from "./types";

// --- helpers ---------------------------------------------------------------------

type Item = Partial<{
  product_code: string; size_mm: number; quantity: number; quantity_unit: string; price: number; price_unit: string;
}>;

function call(start: DealState = createDeal()) {
  let state = start;
  let count = 0;
  const say = (party: Party, intent: string, items: Item[] = [], terms: object = {}, confidence = 0.95) => {
    count += 1;
    const extraction = parseExtraction({ intent, items, terms, llm_confidence: confidence, translation: `T${count}` });
    const result = processTurn(state, { id: `t${count}`, party, at: count * 1000, extraction });
    state = result.state;
    return result.actions;
  };
  return {
    seller: (intent: string, items?: Item[], terms?: object, confidence?: number) => say("seller", intent, items, terms, confidence),
    buyer: (intent: string, items?: Item[], terms?: object, confidence?: number) => say("buyer", intent, items, terms, confidence),
    close: (party: Party) => {
      const result = requestClose(state, party);
      state = result.state;
      return result.actions;
    },
    get state() {
      return state;
    },
  };
}

const types = (actions: Action[]) => actions.map((action) => action.type);
const A = { product_code: "E6013", size_mm: 2.5 };
const B = { product_code: "E6013", size_mm: 3.15 };
const C7018 = { product_code: "E7018", size_mm: 3.15 };
const box = (price: number) => ({ price, price_unit: "per_box" });
const boxes = (quantity: number) => ({ quantity, quantity_unit: "box" });

/** SPEC 4, turns 1 to 8. */
function negotiated() {
  const c = call();
  c.buyer("request", [{ ...A, ...boxes(300) }, { ...B, ...boxes(200) }]);
  c.seller("offer", [{ size_mm: 2.5, price: 1500 }, { size_mm: 3.15, price: 1450 }]);
  c.seller("clarification_answer", [{ price_unit: "per_box" }]);
  c.buyer("counter_offer", [{ size_mm: 3.15, ...box(1380) }], { credit_days: 45 });
  c.seller("counter_offer", [{ size_mm: 3.15, price: 1410 }, { size_mm: 2.5, price: 1480 }], { credit_days: 30 });
  c.buyer("accept", [], { freight_paid_by: "buyer", delivery_days: 7 });
  return c;
}
function readBackDone() {
  const c = negotiated();
  c.seller("close", [], { delivery_days: 7 });
  return c;
}
function confirmed() {
  const c = readBackDone();
  c.seller("confirm_yes");
  c.buyer("confirm_yes");
  return c;
}
const simple = (item: Item = { ...B, ...boxes(10), ...box(1450) }) => {
  const c = call();
  c.seller("offer", [item]);
  return c;
};

// --- tests -----------------------------------------------------------------------

describe("the full SPEC section 4 negotiation", () => {
  it("runs turn by turn exactly as scripted", () => {
    const c = call();

    let actions = c.buyer("request", [{ ...A, ...boxes(300) }, { ...B, ...boxes(200) }]);
    expect(actions).toEqual([{ type: "deliver", to: "seller", translation: "T1" }]);
    expect(c.state.lines.map((line) => [line.product, line.sizeMm, line.quantity.value, line.quantity.status])).toEqual([
      ["E6013", 2.5, { amount: 300, unit: "box" }, "heard"],
      ["E6013", 3.15, { amount: 200, unit: "box" }, "heard"],
    ]);

    actions = c.seller("offer", [{ size_mm: 2.5, price: 1500 }, { size_mm: 3.15, price: 1450 }]);
    expect(types(actions)).toEqual(["ask_price_unit"]);
    expect(renderAction(c.state, actions[0], "hi-IN")).toBe("₹1,500 और ₹1,450 — प्रति बॉक्स या प्रति किलो?");
    expect(c.state.lines.map((line) => line.price.status)).toEqual(["needs_clarification", "needs_clarification"]);
    expect(c.state.history.filter((entry) => "field" in entry.ref && entry.ref.field === "price")).toEqual([]);

    actions = c.seller("clarification_answer", [{ price_unit: "per_box" }]);
    expect(types(actions)).toEqual(["deliver_resolved"]);
    expect(actions[0].to).toBe("buyer");
    expect(renderAction(c.state, actions[0], "bn-IN")).toBe("2.5 mm প্রতি বক্স ₹1,500, 3.15 mm প্রতি বক্স ₹1,450।");

    actions = c.buyer("counter_offer", [{ size_mm: 3.15, ...box(1380) }], { credit_days: 45 });
    expect(types(actions).sort()).toEqual(["deliver", "floor_nudge"]);
    const nudge = actions.find((action) => action.type === "floor_nudge")!;
    expect(nudge).toMatchObject({ to: "seller", silent: true, offer: 1380, floor: 1400 });
    expect(renderAction(c.state, nudge, "hi-IN")).toBe("₹1,380 आपकी न्यूनतम कीमत ₹1,400 से कम है (E6013 3.15 mm)");

    actions = c.seller("counter_offer", [{ size_mm: 3.15, price: 1410 }, { size_mm: 2.5, price: 1480 }], { credit_days: 30 });
    expect(types(actions)).toEqual(["deliver"]);
    expect(priceHistory(c.state, c.state.lines[1].id).map((entry) => (entry.to as { amount: number }).amount)).toEqual([1450, 1380, 1410]);

    actions = c.buyer("unclear", [], {}, 0.2);
    expect(actions).toEqual([{ type: "didnt_catch", to: "buyer", repeated: false }]);

    c.buyer("accept", [], { freight_paid_by: "buyer", delivery_days: 7 });
    actions = c.seller("close", [], { delivery_days: 7 });
    expect(types(actions)).toEqual(["deliver", "read_back", "read_back"]);
    expect(c.state.phase).toBe("awaiting_confirmation");

    expect(types(c.seller("confirm_yes"))).toEqual(["deliver"]);
    expect(canApprove(c.state)).toBe(false);
    expect(types(c.buyer("confirm_yes"))).toEqual(["deliver", "deal_confirmed", "deal_confirmed"]);
    expect(canApprove(c.state)).toBe(true);
    expect(c.state.lines.map(lineTotal)).toEqual([444000, 282000]);
    expect(computeTotals(c.state)).toEqual({ subtotal: 726000, gst: 130680, total: 856680 });
  });

  it("reads back the exact terms in each language", () => {
    const { state } = readBackDone();
    // SPEC 6.5, word for word. The buyer pays freight here, so "your side" is the buyer.
    const spec = readFileSync("docs/SPEC.md", "utf8");
    const hindi = renderReadBack(state, "hi-IN", "buyer");
    const bengali = renderReadBack(state, "bn-IN", "buyer");
    expect(spec).toContain(`"${hindi}"`);
    expect(spec).toContain(`"${bengali}"`);
    // The seller must not be told that he pays.
    expect(renderReadBack(state, "hi-IN", "seller")).toBe(hindi.replace("आपकी तरफ़ से", "खरीदार की तरफ़ से"));
    for (const { code } of LANGUAGES) {
      const text = renderReadBack(state, code, "seller");
      for (const part of ["E6013 2.5 mm", "300", "₹1,480", "E6013 3.15 mm", "200", "₹1,410", "₹7,26,000", "18%", "30", "7"]) {
        expect(text).toContain(part);
      }
    }
  });

  it("never changes the state it was given", () => {
    const before = negotiated().state;
    const copy = structuredClone(before);
    processTurn(before, { id: "x", party: "seller", at: 1, extraction: parseExtraction({ intent: "close", llm_confidence: 1 }) });
    expect(before).toEqual(copy);
  });
});

describe("unit ambiguity", () => {
  it("accepts an answer that repeats the number", () => {
    const c = call();
    c.seller("offer", [{ ...B, price: 1450 }]);
    c.seller("clarification_answer", [{ price: 1450, price_unit: "per_box" }]);
    expect(c.state.lines[0].price).toMatchObject({ value: { amount: 1450, unit: "per_box" }, status: "heard" });
    expect(c.state.pending).toEqual([]);
  });

  it("asks again when the answer has no unit, and tells the buyer nothing", () => {
    const c = call();
    c.seller("offer", [{ ...B, price: 1450 }]);
    expect(types(c.seller("clarification_answer"))).toEqual(["ask_price_unit"]);
  });

  it("settles different units for different lines", () => {
    const c = call();
    c.seller("offer", [{ ...A, price: 1500 }, { ...B, price: 75 }]);
    c.seller("clarification_answer", [{ size_mm: 2.5, price_unit: "per_box" }, { size_mm: 3.15, price_unit: "per_kg" }]);
    expect(c.state.lines.map((line) => line.price.value?.unit)).toEqual(["per_box", "per_kg"]);
  });

  it("does not pick a unit when one answer gives two", () => {
    const c = call();
    c.seller("offer", [{ ...B, price: 1450 }]);
    expect(types(c.seller("clarification_answer", [{ price_unit: "per_box" }, { price_unit: "per_kg" }]))).toEqual(["ask_price_unit"]);
  });

  it("holds terms said alongside an unclear price and sends everything together", () => {
    const c = call();
    c.seller("offer", [{ ...B, price: 1450 }], { credit_days: 15 });
    const [action] = c.seller("clarification_answer", [{ price_unit: "per_box" }]);
    expect(renderAction(c.state, action, "en-IN")).toBe("E6013 3.15 mm at ₹1,450 per box, credit 15 days.");
  });

  it("a fresh price with a unit replaces the open question", () => {
    const c = call();
    c.seller("offer", [{ ...B, price: 1450 }]);
    const actions = c.seller("offer", [{ ...B, ...box(1440) }]);
    expect(types(actions)).toEqual(["deliver_resolved"]);
    expect(c.state.pending).toEqual([]);
  });

  it("reuses the agreed unit only for a sensible number", () => {
    const c = simple();
    expect(types(c.seller("offer", [{ ...B, price: 1410 }]))).toEqual(["deliver"]);
    expect(types(c.seller("offer", [{ ...B, price: 74 }]))).toEqual(["ask_price_unit"]);
  });

  it("asks for the unit of a bare quantity", () => {
    const c = call();
    const actions = c.buyer("request", [{ ...B, quantity: 200 }]);
    expect(types(actions)).toEqual(["ask_quantity_unit"]);
    c.buyer("clarification_answer", [{ quantity_unit: "box" }]);
    expect(c.state.lines[0].quantity).toMatchObject({ value: { amount: 200, unit: "box" }, status: "heard" });
  });

  it("asks quantity and price units separately, then sends both", () => {
    const c = call();
    expect(types(c.seller("offer", [{ ...B, quantity: 200, price: 1450 }]))).toEqual(["ask_quantity_unit"]);
    expect(types(c.seller("clarification_answer", [{ quantity_unit: "box" }]))).toEqual(["ask_price_unit"]);
    expect(types(c.seller("clarification_answer", [{ price_unit: "per_box" }]))).toEqual(["deliver_resolved"]);
  });

  it("lets plain talk through while a question is open", () => {
    const c = call();
    c.seller("offer", [{ ...B, price: 1450 }]);
    expect(types(c.seller("smalltalk"))).toEqual(["deliver", "ask_price_unit"]);
  });

  it("drops a held offer the other side has already overtaken", () => {
    const c = call();
    c.seller("offer", [{ ...B, price: 1450 }]);
    const actions = c.buyer("offer", [{ ...B, ...box(1420) }]);
    expect(types(actions)).toEqual(["deliver"]);
    expect(c.state.lines[0].price).toMatchObject({ value: { amount: 1420, unit: "per_box" }, by: "buyer" });
    expect(c.state.held.seller).toBeNull();
  });

  it("never sends a held term the other side has since changed", () => {
    const c = call();
    c.seller("offer", [{ ...B, price: 1450 }], { credit_days: 15 });
    expect(types(c.buyer("counter_offer", [{ ...B, ...box(1420) }], { credit_days: 60 }))).toEqual(["deliver"]);
  });
});

describe("implausible units", () => {
  it.each([
    [{ ...B, price: 1450, price_unit: "per_kg" }, "per_box"],
    [{ ...B, price: 75, price_unit: "per_box" }, "per_kg"],
    [{ ...C7018, price: 2300, price_unit: "per_kg" }, "per_box"],
  ])("questions %o", (item, suggested) => {
    const c = call();
    expect(c.seller("offer", [item])).toEqual([expect.objectContaining({ type: "ask_implausible_unit", suggested })]);
  });

  it("yes switches to the suggested unit", () => {
    const c = call();
    c.seller("offer", [{ ...B, price: 1450, price_unit: "per_kg" }]);
    c.seller("confirm_yes");
    expect(c.state.lines[0].price.value).toEqual({ amount: 1450, unit: "per_box" });
  });

  it("no keeps what was said and does not ask twice", () => {
    const c = call();
    c.seller("offer", [{ ...B, price: 1450, price_unit: "per_kg" }]);
    c.seller("confirm_no");
    expect(c.state.lines[0].price).toMatchObject({ value: { amount: 1450, unit: "per_kg" }, status: "heard" });
    expect(c.state.pending).toEqual([]);
  });

  it("still checks plausibility after a unit answer", () => {
    const c = call();
    c.seller("offer", [{ ...B, price: 1450 }]);
    expect(types(c.seller("clarification_answer", [{ price_unit: "per_kg" }]))).toEqual(["ask_implausible_unit"]);
  });
});

describe("floor nudge", () => {
  it("fires below the floor, not at it, for either side's offer", () => {
    expect(types(call().buyer("offer", [{ ...B, ...box(1400) }]))).not.toContain("floor_nudge");
    expect(types(call().buyer("offer", [{ ...B, ...box(1399) }]))).toContain("floor_nudge");
    expect(types(call().seller("offer", [{ ...B, ...box(1399) }]))).toContain("floor_nudge");
  });

  it("converts the floor for per-kg prices", () => {
    const actions = call().buyer("offer", [{ ...A, price: 70, price_unit: "per_kg" }]);
    expect(actions).toContainEqual(expect.objectContaining({ type: "floor_nudge", floor: 71 }));
  });

  it("never reaches the buyer", () => {
    const c = call();
    const all = [...c.buyer("offer", [{ ...B, ...box(1000) }]), ...c.seller("offer", [{ ...A, ...box(1100) }])];
    for (const action of all.filter((entry) => entry.to === "buyer")) {
      expect(renderAction(c.state, action, "en-IN")).not.toMatch(/floor|1,400|1,420/);
    }
  });

  it("warns when a product is outside the catalogue", () => {
    const actions = call().buyer("request", [{ product_code: "E6013", size_mm: 4, ...boxes(10) }]);
    expect(types(actions)).toContain("not_in_catalogue");
  });
});

describe("which product", () => {
  it("asks when a price could mean two lines, then applies it", () => {
    const c = call();
    c.buyer("request", [{ ...A, ...boxes(1) }, { ...B, ...boxes(1) }]);
    expect(types(c.seller("offer", [box(1450)]))).toEqual(["ask_which_item"]);
    expect(types(c.seller("clarification_answer", [{ size_mm: 3.15 }]))).toEqual(["deliver_resolved"]);
    expect(c.state.lines[1].price.value).toEqual({ amount: 1450, unit: "per_box" });
    expect(c.state.lines[0].price.value).toBeNull();
  });

  it("does not guess a size, so a floor can always be checked", () => {
    const c = call();
    expect(types(c.buyer("offer", [{ product_code: "E6013", ...box(1000) }]))).toEqual(["ask_which_item"]);
    expect(types(c.buyer("clarification_answer", [{ size_mm: 2.5 }]))).toContain("floor_nudge");
  });

  it("a question about a product does not add it to the deal", () => {
    const c = call();
    c.buyer("question", [C7018]);
    expect(c.state.lines).toEqual([]);
  });
});

describe("closing", () => {
  it("asks for each missing field in turn, then reads back", () => {
    const c = simple();
    expect(c.close("seller")).toEqual([expect.objectContaining({ type: "ask_missing", missing: { term: "creditDays" } })]);
    expect(types(c.seller("clarification_answer", [], { credit_days: 0 }))).toContain("ask_missing");
    c.buyer("clarification_answer", [], { freight_paid_by: "seller" });
    expect(types(c.seller("clarification_answer", [], { delivery_days: 5 }))).toEqual(["deliver", "read_back", "read_back"]);
  });

  it("puts a bare answer on the line Setu asked about", () => {
    const c = call();
    c.buyer("request", [{ ...A, ...boxes(1), ...box(1500) }, { ...B, ...boxes(1) }], { credit_days: 1, delivery_days: 1, freight_paid_by: "buyer" });
    const [action] = c.close("seller");
    expect(renderAction(c.state, action, "hi-IN")).toBe("E6013 3.15 mm रेट अभी तय नहीं हुआ है। क्या रखें?");
    c.seller("clarification_answer", [box(1450)]);
    expect(c.state.lines[1].price.value).toEqual({ amount: 1450, unit: "per_box" });
    expect(c.state.phase).toBe("awaiting_confirmation");
  });

  it("does not read back over an open question", () => {
    const c = call();
    c.seller("offer", [{ ...B, ...boxes(1), price: 1450 }], { credit_days: 1, delivery_days: 1, freight_paid_by: "buyer" });
    expect(types(c.seller("close"))).toEqual(["ask_price_unit"]);
    expect(types(c.seller("clarification_answer", [{ price_unit: "per_box" }]))).toEqual(["deliver_resolved", "read_back", "read_back"]);
  });

  it("treats a price that cannot be multiplied by the quantity as missing", () => {
    const c = simple({ ...B, ...boxes(10), price: 5, price_unit: "per_piece" });
    expect(missingFields(c.state)[0]).toEqual({ lineId: c.state.lines[0].id, field: "price" });
    expect(computeTotals(c.state)).toBeNull();
  });

  it("asks for products when nothing has been discussed", () => {
    expect(call().close("buyer")).toEqual([{ type: "ask_missing", to: "buyer", attempt: 1, missing: { field: "items" } }]);
  });
});

describe("confirmation", () => {
  it("needs a clear yes, not just agreement", () => {
    const c = readBackDone();
    expect(types(c.seller("accept"))).toContain("ask_confirm");
    c.buyer("confirm_yes");
    expect(c.state.phase).toBe("awaiting_confirmation");
  });

  it("one side saying yes twice is not a deal", () => {
    const c = readBackDone();
    c.seller("confirm_yes");
    c.seller("confirm_yes");
    expect(canApprove(c.state)).toBe(false);
  });

  it("no with a new line leaves that line's missing quantity empty", () => {
    const c = readBackDone();
    c.buyer("confirm_no", [{ ...C7018, ...box(2400) }]);
    expect(c.state.lines[2].quantity).toEqual({ value: null, status: "empty" });
  });

  it("no reopens the negotiation", () => {
    const c = readBackDone();
    expect(types(c.buyer("confirm_no"))).toEqual(["deliver", "ask_what_to_change"]);
    expect(c.state.phase).toBe("negotiating");
    expect(types(c.seller("offer", [{ ...B, price: 1405 }]))).toEqual(["deliver"]);
  });
});

describe("conflicts", () => {
  it("before close, a change is only history", () => {
    expect(negotiated().state.lines.map((line) => line.price.status)).toEqual(["heard", "heard"]);
  });

  it("after read-back, asks which value is final and tells the other side nothing", () => {
    const c = readBackDone();
    const actions = c.seller("counter_offer", [{ ...B, ...box(1430) }]);
    expect(types(actions)).toEqual(["ask_conflict"]);
    expect(renderAction(c.state, actions[0], "hi-IN")).toBe("पहले ₹1,410 प्रति बॉक्स कहा था, अब ₹1,430 प्रति बॉक्स। कौन सा फाइनल है?");
    expect(c.state.lines[1].price.status).toBe("conflict");
  });

  it("choosing the new value makes both sides confirm again", () => {
    const c = readBackDone();
    c.buyer("confirm_yes");
    c.seller("counter_offer", [{ ...B, ...box(1430) }]);
    const actions = c.seller("clarification_answer", [{ price: 1430 }]);
    expect(types(actions)).toEqual(["deliver_resolved", "read_back", "read_back"]);
    expect(c.state.confirmations).toEqual({ seller: false, buyer: false });
    expect(c.state.lines[1].price.value).toEqual({ amount: 1430, unit: "per_box" });
  });

  it("choosing the old value keeps the terms and asks that side to confirm", () => {
    const c = readBackDone();
    c.seller("counter_offer", [{ ...B, ...box(1430) }]);
    expect(types(c.seller("clarification_answer", [{ price: 1410 }]))).toEqual(["ask_confirm"]);
    expect(c.state.lines[1].price).toMatchObject({ value: { amount: 1410, unit: "per_box" }, status: "awaiting_confirmation" });
  });

  it("whoever wavers must say yes again", () => {
    const c = readBackDone();
    c.seller("confirm_yes");
    c.seller("counter_offer", [{ ...B, ...box(1430) }]);
    c.seller("clarification_answer", [{ price: 1410 }]);
    c.buyer("confirm_yes");
    expect(c.state.phase).toBe("awaiting_confirmation");
    expect(types(c.seller("confirm_yes"))).toContain("deal_confirmed");
  });

  it("a bare yes does not choose, and does not confirm", () => {
    const c = readBackDone();
    c.seller("counter_offer", [], { credit_days: 20 });
    expect(types(c.seller("confirm_yes"))).toEqual(["ask_conflict"]);
    c.buyer("confirm_yes");
    expect(c.state.phase).toBe("awaiting_confirmation");
  });

  it("a yes that changes a term is a conflict, not a confirmation", () => {
    const c = readBackDone();
    c.seller("confirm_yes");
    expect(types(c.buyer("confirm_yes", [], { credit_days: 60 }))).toEqual(["ask_conflict"]);
    expect(c.state.confirmations.buyer).toBe(false);
  });

  it("blocks approval of a confirmed deal until settled", () => {
    const c = confirmed();
    c.buyer("counter_offer", [], { credit_days: 60 });
    expect(canApprove(c.state)).toBe(false);
    c.buyer("clarification_answer", [], { credit_days: 30 });
    expect(canApprove(c.state)).toBe(true);
  });

  it("repeating a confirmed value is not a conflict", () => {
    const c = confirmed();
    expect(types(c.buyer("smalltalk", [{ ...B, ...box(1410) }], { credit_days: 30 }))).toEqual(["deliver"]);
    expect(canApprove(c.state)).toBe(true);
  });

  it("an unclear new price on a locked line becomes a conflict once clear", () => {
    const c = confirmed();
    expect(types(c.seller("offer", [{ ...B, price: 90 }]))).toEqual(["ask_price_unit"]);
    expect(types(c.seller("clarification_answer", [{ price_unit: "per_kg" }]))).toEqual(["ask_conflict"]);
    expect(canApprove(c.state)).toBe(false);
  });

  it("a new line after confirmation needs a new read-back", () => {
    const c = confirmed();
    const actions = c.buyer("request", [{ ...C7018, ...boxes(5) }]);
    expect(types(actions)).toEqual(["deliver", "ask_missing"]);
    expect(types(c.seller("offer", [{ ...C7018, ...box(2400) }]))).toEqual(["deliver", "read_back", "read_back"]);
    expect(canApprove(c.state)).toBe(false);
  });

  it("no from the other side turns a disputed value into an ordinary offer", () => {
    const c = readBackDone();
    c.seller("counter_offer", [{ ...B, ...box(1430) }]);
    c.buyer("confirm_no");
    expect(c.state.pending).toEqual([]);
    expect(c.state.lines[1].price).toMatchObject({ value: { amount: 1430, unit: "per_box" }, status: "heard", by: "seller" });
    expect(c.state.lines[1].price.prior).toBeUndefined();
  });
});

describe("turns Setu did not catch", () => {
  it("changes nothing, and adds a hint the second time in a row", () => {
    const c = negotiated();
    const before = c.state.lines;
    expect(c.buyer("offer", [{ ...B, ...box(1) }], {}, 0.49)).toEqual([{ type: "didnt_catch", to: "buyer", repeated: false }]);
    const second = c.buyer("unclear");
    expect(second).toEqual([{ type: "didnt_catch", to: "buyer", repeated: true }]);
    expect(renderAction(c.state, second[0], "hi-IN")).toContain("फ़ोन पास रखकर");
    expect(c.state.lines).toEqual(before);
    c.buyer("smalltalk");
    expect(c.state.failures.buyer).toBe(0);
  });

  it("counts each side separately", () => {
    const once = didntCatch(createDeal(), "seller").state;
    expect(didntCatch(once, "buyer").actions).toEqual([{ type: "didnt_catch", to: "buyer", repeated: false }]);
  });
});

describe("totals", () => {
  it("converts between boxes and kg", () => {
    expect(computeTotals(simple({ ...B, ...boxes(10), price: 75, price_unit: "per_kg" }).state)?.subtotal).toBe(15000);
    expect(computeTotals(simple({ ...B, quantity: 30, quantity_unit: "kg", ...box(1450) }).state)?.subtotal).toBe(2175);
  });

  it("does not add GST twice when the price includes it", () => {
    const c = simple({ ...B, ...boxes(1), ...box(1475) });
    c.seller("offer", [], { gst: "inclusive" });
    expect(computeTotals(c.state)).toEqual({ subtotal: 1475, gst: 225, total: 1475 });
  });
});

describe("untrusted interpreter output", () => {
  it.each([null, undefined, "text", 7, [], { items: "x", terms: null }, { items: [null, 3] }])("survives %o", (raw) => {
    const extraction = parseExtraction(raw);
    expect(extraction.llm_confidence).toBe(0);
    expect(extraction.intent).toBe("unclear");
  });

  it("drops values that are not clearly valid", () => {
    const { items, terms } = parseExtraction({
      items: [{ product_code: "e 6013", size_mm: "3.15", price: "1,450", price_unit: "box", quantity: -5, quantity_unit: "peti" }],
      terms: { credit_days: 30.5, freight_paid_by: "us", delivery_days: "7", gst: "extra" },
    });
    expect(items[0]).toMatchObject({ product_code: "E6013", size_mm: 3.15, price: null, price_unit: null, quantity: null, quantity_unit: null });
    expect(terms).toEqual({ credit_days: null, freight_paid_by: null, delivery_days: 7, gst: "extra", payment_terms: null, delivery_place: null });
  });
});

describe("Indian number formatting", () => {
  it.each([
    [0, "0"], [71, "71"], [999, "999"], [1480, "1,480"], [99999, "99,999"], [130680, "1,30,680"], [856680, "8,56,680"],
    [12345678, "1,23,45,678"], [1450.5, "1,450.50"], [-2500, "-2,500"],
  ])("%d is %s", (value, expected) => expect(formatNumber(value)).toBe(expected));

  it("adds the rupee sign", () => expect(formatINR(856680)).toBe("₹8,56,680"));
});

describe("refusals", () => {
  it("a refused price is not the speaker's own offer", () => {
    const c = call();
    c.seller("offer", [{ ...B, ...box(1450) }]);
    c.buyer("counter_offer", [{ ...B, ...box(1380) }]);
    expect(types(c.seller("reject", [{ ...B, ...box(1380) }], { credit_days: 45 }))).toEqual(["deliver"]);
    expect(c.state.lines[0].price).toMatchObject({ value: { amount: 1380, unit: "per_box" }, by: "buyer" });
    expect(c.state.terms.creditDays.value).toBeNull();
    expect(priceHistory(c.state, c.state.lines[0].id)).toHaveLength(2);
  });
});
