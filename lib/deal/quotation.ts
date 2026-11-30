import { lineLabel } from "./lines";
import { catalogueFor, computeTotals, lineTotal, type Totals } from "./pricing";
import { canApprove } from "./state";
import type { DealState, FreightPayer, GstMode, Price, Quantity } from "./types";

export const SELLER_NAME = "Rakesh Electrodes, Ludhiana";
export const BUYER_NAME = "Subhash Traders, Kolkata";

export interface Quotation extends Totals {
  number: string;
  confirmedAt: number;
  lines: { label: string; quantity: Quantity; price: Price; amount: number; boxKg: number | null }[];
  creditDays: number;
  freightPaidBy: FreightPayer;
  deliveryDays: number;
  gstMode: GstMode;
}

/** Language-free quotation data. Both phones show this same object, so they cannot disagree. */
export function buildQuotation(state: DealState, confirmedAt: number): Quotation {
  const totals = computeTotals(state);
  if (!canApprove(state) || !totals) throw new Error("Only a confirmed deal can be quoted");
  return {
    ...totals,
    number: "VS-0001",
    confirmedAt,
    lines: state.lines.map((line) => ({
      label: lineLabel(line),
      quantity: line.quantity.value!,
      price: line.price.value!,
      amount: lineTotal(line)!,
      boxKg: catalogueFor(line)?.boxKg ?? null,
    })),
    creditDays: state.terms.creditDays.value!,
    freightPaidBy: state.terms.freightPaidBy.value!,
    deliveryDays: state.terms.deliveryDays.value!,
    gstMode: state.terms.gst.value!,
  };
}
