import { lineTotal } from "./pricing";
import type {
  DealField, DealRules, DealState, FieldRef, FieldStatus, FieldValue, HistoryEntry, LineItem, MissingField, Party, TermName,
} from "./types";

/** The terms the browser demo shows and asks about. Unchanged for phone calls' sake. */
export const TERM_NAMES: TermName[] = ["creditDays", "freightPaidBy", "deliveryDays", "gst"];
/** Every term the engine keeps, including the phone-call ones (payment terms, delivery place). */
export const ALL_TERM_NAMES: TermName[] = [...TERM_NAMES, "paymentTerms", "deliveryPlace"];
const REQUIRED_TERMS: TermName[] = ["creditDays", "freightPaidBy", "deliveryDays"];

/**
 * Phone calls (SPEC-phone-calls 14.5): GST, payment terms and delivery (days and place) must be
 * agreed; freight is optional and defaults from the seller's settings; the delivery place
 * defaults to the buyer's city.
 */
export function phoneRules(defaults: DealRules["defaults"] = {}, productOnCard = true): DealRules {
  return { required: ["gst", "paymentTerms", "deliveryDays", "deliveryPlace"], defaults, ...(productOnCard ? { productOnCard: true } : {}) };
}

export const emptyField = <T>(): DealField<T> => ({ value: null, status: "empty" });

export function createDeal(): DealState {
  return {
    lines: [],
    terms: {
      creditDays: emptyField(), freightPaidBy: emptyField(), deliveryDays: emptyField(), gst: emptyField(),
      paymentTerms: emptyField(), deliveryPlace: emptyField(),
    },
    history: [],
    phase: "negotiating",
    confirmations: { seller: false, buyer: false },
    pending: [],
    held: { seller: null, buyer: null },
    closingBy: null,
    asked: null,
    failures: { seller: 0, buyer: 0 },
    nextId: 1,
  };
}

export const isLocked = (status: FieldStatus) => status === "awaiting_confirmation" || status === "confirmed";

export const sameRef = (a: FieldRef, b: FieldRef): boolean => JSON.stringify(a) === JSON.stringify(b);

export function sameValue(a: FieldValue | null, b: FieldValue | null): boolean {
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return a === b;
  return a.amount === b.amount && a.unit === b.unit;
}

export function getLine(state: DealState, lineId: string): LineItem {
  const line = state.lines.find((entry) => entry.id === lineId);
  if (!line) throw new Error(`Unknown line ${lineId}`);
  return line;
}

export function getField(state: DealState, ref: FieldRef): DealField<FieldValue> {
  const field = "term" in ref ? state.terms[ref.term] : getLine(state, ref.lineId)[ref.field];
  return field as DealField<FieldValue>;
}

export function allRefs(state: DealState): FieldRef[] {
  return [
    ...state.lines.flatMap((line): FieldRef[] => [
      { lineId: line.id, field: "quantity" },
      { lineId: line.id, field: "price" },
    ]),
    ...ALL_TERM_NAMES.map((term): FieldRef => ({ term })),
  ];
}

/** The last value that was clear, ignoring one that is still being questioned. */
export function settled<T>(field: DealField<T>): DealField<T> {
  return field.prior ? { ...field.prior } : field;
}

/** What must still be agreed before the read-back, in the order Setu asks for it. */
export function missingFields(state: DealState): MissingField[] {
  if (state.lines.length === 0) return [{ field: "items" }];
  const missing: MissingField[] = [];
  for (const line of state.lines) {
    // An unmatched product (phone calls) is one thing to settle: which product it is.
    if (!line.product || line.unmatched) missing.push({ lineId: line.id, field: "product" });
    else if (!line.sizeMm && !line.custom) missing.push({ lineId: line.id, field: "size" });
    if (!line.quantity.value?.unit) missing.push({ lineId: line.id, field: "quantity" });
    // A price in a unit that cannot be multiplied by the quantity is not settled either.
    if (!line.price.value?.unit || (line.quantity.value?.unit && lineTotal(line) === null)) {
      missing.push({ lineId: line.id, field: "price" });
    }
  }
  if (!state.rules) {
    for (const term of REQUIRED_TERMS) {
      if (state.terms[term].value === null) missing.push({ term });
    }
    return missing;
  }
  const skipped = new Set(state.skipped ?? []);
  for (const term of state.rules.required) {
    if (skipped.has(term)) continue;
    if (term === "paymentTerms") {
      // "30 days credit" settles payment on its own; "on credit" still needs the days.
      const payment = state.terms.paymentTerms.value;
      if (payment === null && state.terms.creditDays.value === null) missing.push({ term });
      else if (payment === "credit" && state.terms.creditDays.value === null) missing.push({ term: "creditDays" });
      continue;
    }
    if (state.terms[term].value === null) missing.push({ term });
  }
  return missing;
}

/**
 * Who Setu asks for a missing term (SPEC 14.5 "asks the right person"): what is being bought and
 * where it goes is the buyer's to say; rate, GST, payment, freight and delivery time the seller's.
 * Without phone rules, whoever asked to close is asked, as in the browser demo.
 */
export function askedParty(state: DealState, missing: MissingField): Party | null {
  if (!state.rules) return state.closingBy;
  if ("term" in missing) return missing.term === "deliveryPlace" ? "buyer" : "seller";
  if (!("lineId" in missing)) return "buyer";
  // An unmatched product is the seller's to pick (her card, or her words at the close).
  if (state.rules.productOnCard && (missing.field === "product" || missing.field === "size")) return "seller";
  return missing.field === "price" ? "seller" : "buyer";
}

/**
 * Credit days for the bill's due date (SPEC 14.5): advance → 0, on delivery → the delivery days,
 * credit → its days. Null while unknown.
 */
export function creditDaysOf(state: Pick<DealState, "terms">): number | null {
  const { paymentTerms, creditDays, deliveryDays } = state.terms;
  if (paymentTerms.value === "advance") return 0;
  if (paymentTerms.value === "on_delivery") return deliveryDays.value;
  return creditDays.value;
}

/** Figures that changed after being said (SPEC 14.5 change history): old, new, who, when. */
export function changedFigures(state: Pick<DealState, "history">): (HistoryEntry & { from: FieldValue })[] {
  return state.history.filter((entry): entry is HistoryEntry & { from: FieldValue } => entry.from !== null);
}

/** Only a fully confirmed deal with nothing in dispute can become a quotation. */
export function canApprove(state: DealState): boolean {
  return (
    state.phase === "confirmed" &&
    state.pending.length === 0 &&
    state.lines.length > 0 &&
    allRefs(state).every((ref) => ["confirmed", "empty"].includes(getField(state, ref).status))
  );
}

/** Every settled price for a line, oldest first. */
export function priceHistory(state: DealState, lineId: string) {
  return state.history.filter((entry) => "lineId" in entry.ref && entry.ref.lineId === lineId && entry.ref.field === "price");
}
