import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import recorded from "./audio.json";
import { sampleLines } from "./lines";
import { createDeal, didntCatch, processTurn } from "@/lib/deal/engine";
import { renderAction } from "@/lib/deal/lines";
import { floorBreaches } from "@/lib/deal/pricing";
import { buildQuotation } from "@/lib/deal/quotation";
import { canApprove } from "@/lib/deal/state";
import { SAMPLE_LANGUAGES, SAMPLE_SCRIPT } from "./script";

it("plays the whole sample through the real engine and lands on the spec's totals", () => {
  let state = createDeal();
  const seen: Record<string, string[]> = {};
  const breaches: Record<string, number> = {};
  for (const step of SAMPLE_SCRIPT) {
    if (step.kind === "consent") continue;
    const result =
      step.kind === "unclear"
        ? didntCatch(state, step.side)
        : processTurn(state, { id: step.id, party: step.side, at: 0, extraction: step.extraction });
    state = result.state;
    seen[step.id] = result.actions.map((action) => action.type);
    breaches[step.id] = floorBreaches(state).length;
    for (const action of result.actions) expect(renderAction(state, action, SAMPLE_LANGUAGES[action.to])).toBeTruthy();
  }

  expect(seen).toEqual({
    "1": ["deliver"],
    "2": ["ask_price_unit"],
    "3": ["deliver_resolved"],
    "4": ["floor_nudge", "deliver"],
    "5": ["deliver"],
    "6": ["didnt_catch"],
    "7": ["deliver"],
    "8": ["deliver", "read_back", "read_back"],
    "9-seller": ["deliver"],
    "9-buyer": ["deliver", "deal_confirmed", "deal_confirmed"],
  });
  // The warning appears on turn 4 and goes away once the price is back above the floor.
  expect([breaches["3"], breaches["4"], breaches["5"]]).toEqual([0, 1, 0]);
  expect(canApprove(state)).toBe(true);

  const quotation = buildQuotation(state, 0);
  expect(quotation).toMatchObject({ subtotal: 726000, gst: 130680, total: 856680, creditDays: 30, freightPaidBy: "buyer", deliveryDays: 7 });
  expect(quotation.lines.map((line) => line.amount)).toEqual([444000, 282000]);
  expect(JSON.stringify(quotation)).not.toMatch(/floor|1400|1420/);
});

it("refuses to quote a deal that is not confirmed", () => {
  expect(() => buildQuotation(createDeal(), 0)).toThrow();
});

it("has a recording for every line that is heard", () => {
  const missing = sampleLines().filter(({ text, language }) => {
    const file = (recorded as Record<string, string>)[`${language}|${text}`];
    return !file || !existsSync(`public/sample/${file}`);
  });
  // If wording changed, run: npm run sample:audio
  expect(missing).toEqual([]);
});
