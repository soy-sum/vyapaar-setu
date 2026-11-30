import { lineLabel } from "@/lib/deal/lines";
import { sameRef, settled } from "@/lib/deal/state";
import type { DealState, FieldRef, HistoryEntry, Party, Price, Quantity } from "@/lib/deal/types";

export interface SoFarLine {
  id: string;
  label: string;
  quantity: Quantity | null;
  seller: Price | null;
  buyer: Price | null;
}

/**
 * What both sides have actually heard, for the buyer's card. Built from the deal record
 * only: no catalogue, no floor prices, and nothing still held back from the buyer.
 */
export function soFar(deal: DealState): { lines: SoFarLine[]; creditDays: number | null } {
  const heldBack = (ref: FieldRef, entry: HistoryEntry) =>
    entry.by === "seller" && (deal.held.seller?.refs.some((held) => sameRef(held, ref)) ?? false);

  const latest = <T>(ref: FieldRef, by?: Party): T | null =>
    (deal.history.findLast((entry) => sameRef(entry.ref, ref) && (!by || entry.by === by) && !heldBack(ref, entry))?.to as T | undefined) ?? null;

  return {
    lines: deal.lines.flatMap((line) => {
      const price: FieldRef = { lineId: line.id, field: "price" };
      const quantity = latest<Quantity>({ lineId: line.id, field: "quantity" });
      const seller = latest<Price>(price, "seller");
      const buyer = latest<Price>(price, "buyer");
      if (!quantity && !seller && !buyer) return [];
      return [{ id: line.id, label: lineLabel(line), quantity: settled(line.quantity).value ? quantity : null, seller, buyer }];
    }),
    creditDays: latest<number>({ term: "creditDays" }),
  };
}
