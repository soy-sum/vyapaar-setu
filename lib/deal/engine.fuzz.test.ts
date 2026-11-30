import { expect, it } from "vitest";
import { createDeal, processTurn, requestClose } from "./engine";
import { LANGUAGES } from "@/lib/languages";
import { parseExtraction } from "./extraction";
import { renderAction } from "./lines";
import { computeTotals } from "./pricing";
import { allRefs, canApprove, getField } from "./state";
import { INTENTS, type Action, type DealState } from "./types";

/** Seeded, so a failure can be replayed. */
function random(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function check(state: DealState, actions: Action[]) {
  for (const action of actions) {
    for (const { code: language } of LANGUAGES) {
      expect(renderAction(state, action, language)).not.toMatch(/undefined|null|NaN|\{/);
    }
    if (action.type === "floor_nudge" || action.type === "not_in_catalogue") expect(action.to).toBe("seller");
    // Nothing unclear is ever spoken to the other side.
    if (action.type === "deliver_resolved" || action.type === "deliver_corrected") {
      for (const ref of action.refs) expect(["needs_clarification", "conflict"]).not.toContain(getField(state, ref).status);
    }
  }
  for (const ref of allRefs(state)) {
    const field = getField(state, ref);
    const unclear = field.status === "needs_clarification" || field.status === "conflict";
    const asked = state.pending.some((entry) => {
      if (entry.kind === "which_item") return false;
      const about = entry.kind === "conflict" ? entry.ref : { lineId: entry.lineId, field: entry.kind === "quantity_unit" ? "quantity" : "price" };
      return JSON.stringify(about) === JSON.stringify(ref);
    });
    // Every amber or red field has exactly one open question behind it, and no other field does.
    expect(asked).toBe(unclear);
    expect(Boolean(field.prior)).toBe(unclear);
    expect(field.value === null).toBe(field.status === "empty");
  }
  for (const party of ["seller", "buyer"] as const) {
    expect(Boolean(state.held[party])).toBe(state.pending.some((entry) => entry.party === party));
  }
  if (canApprove(state) || state.phase === "awaiting_confirmation" && state.pending.length === 0) {
    expect(computeTotals(state)).not.toBeNull();
  }
}

it("keeps its promises through hundreds of random conversations", () => {
  let approved = 0;
  let disputes = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const next = random(seed);
    const pick = <T,>(options: readonly T[]): T => options[Math.floor(next() * options.length)];
    let state = createDeal();
    for (let turn = 0; turn < 30; turn++) {
      const party = pick(["seller", "buyer"] as const);
      let result;
      if (next() < 0.05) {
        result = requestClose(state, party);
      } else {
        const items = Array.from({ length: pick([0, 0, 1, 1, 2]) }, () => ({
          product_code: pick([null, "E6013", "E7018"]),
          size_mm: pick([null, 2.5, 3.15, 4]),
          quantity: pick([null, null, 5, 300]),
          quantity_unit: pick([null, "box", "kg"]),
          price: pick([null, 75, 1380, 1450, 2400]),
          price_unit: pick([null, "per_box", "per_kg", "per_piece"]),
        }));
        const terms = {
          credit_days: pick([null, null, 0, 30]),
          freight_paid_by: pick([null, null, "buyer", "seller"]),
          delivery_days: pick([null, null, 7]),
          gst: pick([null, null, null, "inclusive", "extra"]),
        };
        const calm = next() < 0.5;
        const intent = calm ? pick(["close", "confirm_yes", "clarification_answer"] as const) : pick(INTENTS);
        const extraction = parseExtraction({
          numbers: (seed * 31 + turn) % 10 === 0 ? "corrected" : "checked", intent, items: calm ? items.slice(0, 1) : items, terms: calm ? {} : terms, llm_confidence: 0.9, translation: "T",
        });
        const corrected = extraction.numbers === "corrected";
        result = processTurn(state, { id: `t${turn}`, party, at: turn, extraction });
        // A translation with wrong numbers is never spoken.
        if (corrected) expect(result.actions.some((action) => action.type === "deliver")).toBe(false);
      }
      try {
        check(result.state, result.actions);
      } catch (error) {
        throw new Error(`seed ${seed}, turn ${turn}: ${(error as Error).message}`);
      }
      state = result.state;
      if (canApprove(state)) approved++;
      if (state.pending.some((entry) => entry.kind === "conflict")) disputes++;
    }
  }
  // The walk must actually reach the interesting places.
  expect(approved).toBeGreaterThan(0);
  expect(disputes).toBeGreaterThan(0);
}, 60_000);
