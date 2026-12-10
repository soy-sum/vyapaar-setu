import { CATALOGUE, GST_RATE, type CatalogueItem } from "@/lib/catalogue";
import type { DealState, Floors, GstRates, LineItem, Price, PriceUnit, Unit } from "./types";

/** SPEC 6.2: how close a price must be to a list price to be taken for that unit. */
export const PLAUSIBLE_RANGE = 0.3;

export function catalogueFor(line: Pick<LineItem, "product" | "sizeMm">): CatalogueItem | null {
  return CATALOGUE.find((item) => item.grade === line.product && item.sizeMm === line.sizeMm) ?? null;
}

const near = (amount: number, reference: number) => Math.abs(amount - reference) <= reference * PLAUSIBLE_RANGE;

/** The unit the speaker probably meant, if the one they said looks wrong. */
export function suggestedUnit(price: Price, item: CatalogueItem | null): PriceUnit | null {
  if (!item) return null;
  if (price.unit === "per_kg" && near(price.amount, item.pricePerBox)) return "per_box";
  if (price.unit === "per_box" && near(price.amount, item.pricePerKg)) return "per_kg";
  return null;
}

/**
 * A bare number may reuse the unit already agreed for that line ("make it 1410"),
 * but only if it is a sensible price in that unit. Otherwise we ask.
 */
export function canReuseUnit(amount: number, agreed: Price, item: CatalogueItem | null): boolean {
  if (item && agreed.unit === "per_box") return near(amount, item.pricePerBox);
  if (item && agreed.unit === "per_kg") return near(amount, item.pricePerKg);
  return near(amount, agreed.amount);
}

/** Floor in the unit being discussed, or null when it cannot be converted exactly. */
export function floorIn(unit: PriceUnit, item: CatalogueItem | null, floors: Floors = {}): number | null {
  if (!item) return null;
  if (unit === "per_box") return floors[item.id]?.per_box ?? item.floorPerBox;
  if (unit === "per_kg") return floors[item.id]?.per_kg ?? item.floorPerKg;
  return null;
}

export interface FloorBreach {
  line: LineItem;
  offer: number;
  floor: number;
}

/** Lines whose current clear price is under the floor. For the seller's screen only. */
export function floorBreaches(state: Pick<DealState, "lines" | "floors">): FloorBreach[] {
  return state.lines.flatMap((line) => {
    const price = line.price.value;
    if (!price?.unit || line.price.status === "needs_clarification") return [];
    const floor = floorIn(price.unit, catalogueFor(line), state.floors);
    return floor !== null && price.amount < floor ? [{ line, offer: price.amount, floor }] : [];
  });
}

function convertQuantity(amount: number, from: Unit, to: Unit, item: CatalogueItem | null): number | null {
  if (from === to) return amount;
  if (!item) return null;
  if (from === "box" && to === "kg") return amount * item.boxKg;
  if (from === "kg" && to === "box") return amount / item.boxKg;
  return null;
}

const toPaise = (rupees: number) => Math.round(rupees * 100);

function linePaise(line: LineItem): number | null {
  const quantity = line.quantity.value;
  const price = line.price.value;
  if (!quantity?.unit || !price?.unit) return null;
  const count = convertQuantity(quantity.amount, quantity.unit, price.unit.slice(4) as Unit, catalogueFor(line));
  return count === null ? null : toPaise(count * price.amount);
}

export function lineTotal(line: LineItem): number | null {
  const paise = linePaise(line);
  return paise === null ? null : paise / 100;
}

export interface Totals {
  subtotal: number;
  gst: number;
  total: number;
}

/** A line's GST rate as a fraction: the seller's rate for that product, else 18%. */
export function gstRateOf(line: Pick<LineItem, "product" | "sizeMm">, rates: GstRates = {}): number {
  const item = catalogueFor(line);
  const percent = item ? rates[item.id] : undefined;
  return percent !== undefined ? percent / 100 : GST_RATE;
}

/**
 * Null until every line can be priced exactly. Subtotal excludes GST only when GST is extra.
 * Each line takes its product's GST rate (phone calls pass the seller's rates; otherwise 18%).
 */
export function computeTotals(state: Pick<DealState, "lines" | "terms"> & { gstRates?: GstRates }): Totals | null {
  if (state.lines.length === 0) return null;
  const inclusive = state.terms.gst.value === "inclusive";
  let subtotal = 0;
  let gst = 0;
  for (const line of state.lines) {
    const amount = linePaise(line);
    if (amount === null) return null;
    const rate = gstRateOf(line, state.gstRates);
    subtotal += amount;
    gst += inclusive ? amount - amount / (1 + rate) : amount * rate;
  }
  gst = Math.round(gst);
  return { subtotal: subtotal / 100, gst: gst / 100, total: (inclusive ? subtotal : subtotal + gst) / 100 };
}
