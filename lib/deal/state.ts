import type { DealCard, DealField, DealFieldName, DealUpdate } from "./types";

export const DEAL_FIELDS: { name: DealFieldName; label: string }[] = [
  { name: "product", label: "Product" },
  { name: "sizeMm", label: "Size" },
  { name: "quantity", label: "Quantity" },
  { name: "unit", label: "Unit" },
  { name: "price", label: "Price" },
  { name: "creditDays", label: "Credit days" },
  { name: "freight", label: "Freight" },
  { name: "delivery", label: "Delivery" },
];

const empty = <T>(): DealField<T> => ({ value: null, status: "empty" });

export function createEmptyDeal(): DealCard {
  return {
    product: empty(),
    sizeMm: empty(),
    quantity: empty(),
    unit: empty(),
    price: empty(),
    creditDays: empty(),
    freight: empty(),
    delivery: empty(),
  };
}

// Stub: ambiguity rules, the floor check and confirmation come in a later step.
export function applyDealUpdate(deal: DealCard, update: DealUpdate): DealCard {
  return { ...deal, ...update };
}
