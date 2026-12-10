import { INTENTS, type ExtractedItem, type Extraction, type GstMode, type PaymentTerms, type PriceUnit, type Unit } from "./types";

export const UNITS: readonly Unit[] = ["box", "kg", "packet", "piece"];

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): T | null =>
  allowed.find((entry) => entry === value) ?? null;

/** Anything that is not clearly a number becomes null: unclear is asked, never guessed. */
function number(value: unknown, min: number): number | null {
  const parsed = typeof value === "string" && /^\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) && parsed >= min ? parsed : null;
}

function wholeDays(value: unknown): number | null {
  const days = number(value, 0);
  return days !== null && Number.isInteger(days) ? days : null;
}

function positive(value: unknown): number | null {
  const parsed = number(value, 0);
  return parsed === 0 ? null : parsed;
}

function parseItem(raw: unknown): ExtractedItem {
  const item = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const code = text(item.product_code).toUpperCase().replace(/[\s-]/g, "");
  return {
    // "6013" and "E6013" are the same electrode.
    product_code: code && code !== "NULL" ? code.replace(/^(?=\d{4}$)/, "E") : null,
    size_mm: positive(item.size_mm),
    quantity: positive(item.quantity),
    quantity_unit: oneOf<Unit>(item.quantity_unit, UNITS),
    price: positive(item.price),
    price_unit: oneOf<PriceUnit>(item.price_unit, UNITS.map((unit): PriceUnit => `per_${unit}`)),
    raw_number_text: text(item.raw_number_text),
  };
}

/** Turns untrusted interpreter output into a safe Extraction. Never throws. */
export function parseExtraction(raw: unknown): Extraction {
  const data = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const terms = (data.terms && typeof data.terms === "object" ? data.terms : {}) as Record<string, unknown>;
  return {
    transcript_clean: text(data.transcript_clean),
    translation: text(data.translation),
    translation_english: text(data.translation_english),
    intent: oneOf(data.intent, INTENTS) ?? "unclear",
    items: Array.isArray(data.items) ? data.items.map(parseItem) : [],
    terms: {
      credit_days: wholeDays(terms.credit_days),
      freight_paid_by: oneOf(terms.freight_paid_by, ["seller", "buyer"] as const),
      delivery_days: wholeDays(terms.delivery_days),
      gst: oneOf<GstMode>(terms.gst, ["inclusive", "extra"]),
      payment_terms: oneOf<PaymentTerms>(terms.payment_terms, ["advance", "on_delivery", "credit"]),
      // A place name, not a sentence: anything long or empty is dropped.
      delivery_place: text(terms.delivery_place).slice(0, 60) || null,
    },
    llm_confidence: Math.min(1, number(data.llm_confidence, 0) ?? 0),
    notes: text(data.notes),
    numbers: data.numbers === "corrected" ? "corrected" : "checked",
  };
}
