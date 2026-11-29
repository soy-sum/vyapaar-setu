export type Party = "seller" | "buyer";
export type PriceUnit = "box" | "kg";

/** "ambiguous" fields block the final read-back until someone clarifies them. */
export type FieldStatus = "empty" | "heard" | "ambiguous" | "confirmed";

export interface DealField<T> {
  value: T | null;
  status: FieldStatus;
  /** Who last stated it, and in which turn. */
  by?: Party;
  turnId?: string;
  note?: string;
}

export interface DealCard {
  product: DealField<string>;
  sizeMm: DealField<number>;
  quantity: DealField<number>;
  unit: DealField<PriceUnit>;
  price: DealField<number>;
  creditDays: DealField<number>;
  freight: DealField<string>;
  delivery: DealField<string>;
}

export type DealFieldName = keyof DealCard;
export type DealUpdate = { [K in DealFieldName]?: DealField<NonNullable<DealCard[K]["value"]>> };

export interface Turn {
  id: string;
  party: Party;
  original: string;
  translated: string;
}
