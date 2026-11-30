import { catalogueFor, floorIn } from "./pricing";
import type { DealState, Extraction, LineItem, Price } from "./types";

/** A price the buyer has put on the table. For the seller's screen only: it can carry the floor. */
export interface BuyerOffer {
  /** Changes when the buyer names a new price. */
  key: string;
  line: LineItem;
  price: Price;
  /** The seller's own last price for this line. */
  sellerPrice: Price | null;
  /** Set only when the offer is below it. */
  floor: Price | null;
}

export function buyerOffers(deal: DealState): BuyerOffer[] {
  // Nothing is shown while the buyer is still being asked what they meant.
  if (deal.phase !== "negotiating" || deal.held.buyer) return [];
  return deal.lines.flatMap((line) => {
    const { value: price, status, by, turnId } = line.price;
    if (!price?.unit || by !== "buyer" || status !== "heard") return [];
    const sellerPrice = deal.history.findLast(
      ({ ref, by: who }) => who === "seller" && "lineId" in ref && ref.lineId === line.id && ref.field === "price",
    )?.to as Price | undefined;
    const floor = floorIn(price.unit, catalogueFor(line), deal.floors);
    return [{
      key: `${line.id}|${turnId}|${price.amount}`,
      line,
      price,
      sellerPrice: sellerPrice ?? null,
      floor: floor !== null && price.amount < floor ? { amount: floor, unit: price.unit } : null,
    }];
  });
}

/** Whether a turn carries numbers its speaker should see before they count. */
export function hasNumbers({ intent, items, terms, llm_confidence }: Extraction): boolean {
  // These are asked again or ignored by the engine, so there is nothing to confirm.
  if (intent === "reject" || intent === "unclear" || llm_confidence < 0.5) return false;
  return items.some((item) => item.price !== null || item.quantity !== null) || terms.credit_days !== null || terms.delivery_days !== null;
}
