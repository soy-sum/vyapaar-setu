// The live quotation card (SPEC-phone-calls 14.6): what the seller's app shows during a call,
// built from the deal state only. Pure; the call server builds it after every change and the
// app draws it. The whole card is for the seller's own app; `private` is the part that must
// carry the lock icon (floors and last rates), and none of it is ever spoken to the buyer.

import { formatINR } from "./format";
import { lineLabel, renderTerm, renderValue } from "./lines";
import { catalogueFor, computeTotals, floorIn, gstRateOf, lineTotal } from "./pricing";
import { changedFigures, creditDaysOf, missingFields } from "./state";
import type { DealField, DealState, FieldRef, FieldValue, MissingField, Party, Price, TermName } from "./types";

/** confirmed = solid + check; confirming = dashed + "confirming…"; checking = Setu is asking. */
export type FigureState = "confirmed" | "confirming" | "checking" | "empty";

export interface CardFigure {
  text: string | null;
  state: FigureState;
  /** The figure was settled before and then changed: the old value struck through, and who changed it. */
  changed?: { from: string; by: Party };
}

export type CardStatus = "drafting" | "reading_back" | "agreed_on_call";

export interface LiveCard {
  status: CardStatus;
  /** Which read-back this is: the seller's Confirm is accepted once, for this version only. */
  version: number;
  items: {
    id: string;
    label: string;
    quantity: CardFigure;
    rate: CardFigure;
    amount: number | null;
    /** Phone calls: the product as said is not matched yet; the seller picks it (choices below). */
    unmatched: boolean;
  }[];
  /** The seller's products, to pick an unmatched line from. */
  choices: { product: string; sizeMm: number; label: string }[];
  terms: {
    freight: CardFigure;
    delivery: CardFigure;
    payment: CardFigure;
    /** For a credit or on-delivery payment: days until the bill is due. */
    dueInDays: number | null;
    gst: CardFigure;
    validityDays: number;
  };
  totals: {
    subtotal: number;
    gstType: "igst" | "cgst_sgst" | null;
    /** Percent when every line has the same rate. */
    gstRate: number | null;
    gst: number;
    total: number;
    inclusive: boolean;
  } | null;
  stillToAgree: { key: string; label: string; term: TermName | null; ask: Party | null }[];
  /** During and after the read-back: each side's yes (true), no (false) or not yet (null). */
  readBack: { seller: boolean | null; buyer: boolean | null } | null;
  /** Only you see this. */
  private: { lines: { id: string; label: string; aboveFloor: number | null; floor: number | null; unit: string | null; lastRate: string | null }[] };
}

export interface CardContext {
  gstType?: "igst" | "cgst_sgst" | null;
  validityDays?: number;
  /** The last agreed rate to this buyer, by catalogue id (seller only). */
  lastRates?: Record<string, Price>;
  /** Who said no at the last read-back, until the next one starts. */
  readBackNo?: Party | null;
  /** The read-back's version (the call server counts them). */
  version?: number;
  /** The seller's products (catalogue matches), offered for an unmatched line. */
  choices?: { product: string; sizeMm: number; label: string }[];
}

const EN = "en-IN";
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function stateOf(field: DealField<unknown>): FigureState {
  if (field.value === null) return field.status === "needs_clarification" || field.status === "conflict" ? "checking" : "empty";
  if (field.status === "confirmed") return "confirmed";
  if (field.status === "needs_clarification" || field.status === "conflict") return "checking";
  return "confirming";
}

function figure(state: DealState, ref: FieldRef, field: DealField<FieldValue>, text: (value: FieldValue) => string): CardFigure {
  const out: CardFigure = { text: field.value === null ? null : capital(text(field.value)), state: stateOf(field) };
  const key = JSON.stringify(ref);
  const change = changedFigures(state).filter((entry) => JSON.stringify(entry.ref) === key).at(-1);
  if (change && field.value !== null) out.changed = { from: capital(text(change.from)), by: change.by };
  return out;
}

const MISSING_LABEL: Record<string, string> = {
  items: "What is being bought",
  product: "Product",
  size: "Size",
  quantity: "Quantity and unit",
  price: "Rate",
  gst: "GST: extra or included",
  paymentTerms: "Payment terms",
  creditDays: "Days of credit",
  deliveryDays: "Delivery date",
  deliveryPlace: "Delivery place",
  freightPaidBy: "Freight",
};

function missingItem(state: DealState, missing: MissingField): LiveCard["stillToAgree"][number] {
  if ("term" in missing) {
    return { key: missing.term, label: MISSING_LABEL[missing.term] ?? missing.term, term: missing.term, ask: missing.term === "deliveryPlace" ? "buyer" : "seller" };
  }
  if (!("lineId" in missing)) return { key: "items", label: MISSING_LABEL.items, term: null, ask: "buyer" };
  const line = state.lines.find((l) => l.id === missing.lineId);
  const label = `${MISSING_LABEL[missing.field]}${line && (line.product || line.sizeMm) ? ` (${lineLabel(line)})` : ""}`;
  // Phone calls: an unmatched product or size is the seller's to pick.
  const sellerPicks = Boolean(state.rules?.productOnCard) && (missing.field === "product" || missing.field === "size");
  return { key: `${missing.lineId}:${missing.field}`, label, term: null, ask: missing.field === "price" || sellerPicks ? "seller" : "buyer" };
}

export function buildCard(state: DealState, context: CardContext = {}): LiveCard {
  const { terms } = state;
  const payment: CardFigure = terms.paymentTerms.value === "advance" || terms.paymentTerms.value === "on_delivery"
    ? figure(state, { term: "paymentTerms" }, terms.paymentTerms as DealField<FieldValue>, (v) => renderValue({ term: "paymentTerms" }, v, EN))
    : figure(state, { term: "creditDays" }, terms.creditDays as DealField<FieldValue>, (v) => renderTerm("creditDays", v, EN));
  // Defaults from the seller's settings show from the start; they are read back unless changed.
  const defaults = state.rules?.defaults ?? {};
  const days = terms.deliveryDays.value;
  const place = terms.deliveryPlace.value ?? (defaults.deliveryPlace || null);
  const delivery: CardFigure = {
    text: days === null && place === null ? null : capital([days === null ? null : renderTerm("deliveryDays", days, EN), place].filter(Boolean).join(", ")),
    state: days === null || place === null ? (days === null && place === null ? "empty" : "confirming") : stateOf(terms.deliveryDays.status === "confirmed" ? terms.deliveryPlace : terms.deliveryDays),
  };
  const deliveryChange = figure(state, { term: "deliveryDays" }, terms.deliveryDays as DealField<FieldValue>, (v) => renderTerm("deliveryDays", v, EN)).changed;
  if (deliveryChange) delivery.changed = deliveryChange;

  const totals = computeTotals(state);
  const rates = [...new Set(state.lines.map((line) => Math.round(gstRateOf(line, state.gstRates) * 10000) / 100))];
  const status: CardStatus = state.phase === "confirmed" ? "agreed_on_call" : state.phase === "awaiting_confirmation" ? "reading_back" : "drafting";

  return {
    status,
    version: context.version ?? 0,
    items: state.lines.map((line) => ({
      id: line.id,
      label: lineLabel(line),
      quantity: figure(state, { lineId: line.id, field: "quantity" }, line.quantity as DealField<FieldValue>, (v) => renderValue({ lineId: line.id, field: "quantity" }, v, EN)),
      rate: figure(state, { lineId: line.id, field: "price" }, line.price as DealField<FieldValue>, (v) => renderValue({ lineId: line.id, field: "price" }, v, EN)),
      amount: lineTotal(line),
      unmatched: Boolean(line.unmatched),
    })),
    choices: context.choices ?? [],
    terms: {
      freight: terms.freightPaidBy.value === null && defaults.freightPaidBy
        ? { text: capital(renderValue({ term: "freightPaidBy" }, defaults.freightPaidBy, EN)), state: "confirming" }
        : figure(state, { term: "freightPaidBy" }, terms.freightPaidBy as DealField<FieldValue>, (v) => renderValue({ term: "freightPaidBy" }, v, EN)),
      delivery,
      payment,
      dueInDays: terms.paymentTerms.value === "advance" ? null : creditDaysOf(state),
      gst: figure(state, { term: "gst" }, terms.gst as DealField<FieldValue>, (v) => (v === "extra" ? "GST extra" : "GST included")),
      validityDays: context.validityDays ?? 7,
    },
    totals: totals && {
      ...totals,
      gstType: context.gstType ?? null,
      gstRate: rates.length === 1 ? rates[0] : null,
      inclusive: terms.gst.value === "inclusive",
    },
    stillToAgree: state.phase === "negotiating"
      ? missingFields(state).filter((m) => !("term" in m && m.term === "deliveryPlace" && defaults.deliveryPlace)).map((m) => missingItem(state, m))
      : [],
    readBack: status === "agreed_on_call"
      ? { seller: true, buyer: true }
      : status === "reading_back"
        ? { seller: state.confirmations.seller ? true : null, buyer: state.confirmations.buyer ? true : null }
      : context.readBackNo && status === "drafting"
        ? { seller: context.readBackNo === "seller" ? false : null, buyer: context.readBackNo === "buyer" ? false : null }
        : null,
    private: {
      lines: state.lines.map((line) => {
        const item = catalogueFor(line);
        const price = line.price.value;
        const floor = price?.unit ? floorIn(price.unit, item, state.floors) : null;
        const last = item ? context.lastRates?.[item.id] : undefined;
        return {
          id: line.id,
          label: lineLabel(line),
          aboveFloor: price && floor !== null ? price.amount - floor : null,
          floor,
          unit: price?.unit ?? null,
          lastRate: last?.unit ? renderValue({ lineId: line.id, field: "price" }, last, EN) : null,
        };
      }),
    },
  };
}

/** What happened between two cards, in plain words for the app's event line (SPEC 14.6). */
export type CardEvent =
  | { kind: "figure_confirmed"; what: string }
  | { kind: "figure_changed"; what: string; from: string; to: string; by: Party }
  | { kind: "still_to_agree"; count: number }
  | { kind: "read_back_started" }
  | { kind: "answer"; party: Party; yes: boolean }
  | { kind: "status_changed"; status: CardStatus };

function figures(card: LiveCard): [string, CardFigure][] {
  return [
    ...card.items.flatMap((item): [string, CardFigure][] => [[`${item.label} quantity`, item.quantity], [`${item.label} rate`, item.rate]]),
    ["Freight", card.terms.freight], ["Delivery", card.terms.delivery], ["Payment", card.terms.payment], ["GST", card.terms.gst],
  ];
}

export function cardEvents(before: LiveCard | null, after: LiveCard): CardEvent[] {
  const events: CardEvent[] = [];
  const old = new Map(before ? figures(before) : []);
  for (const [what, now] of figures(after)) {
    const was = old.get(what);
    if (now.state === "confirmed" && was?.state !== "confirmed") events.push({ kind: "figure_confirmed", what });
    if (now.changed && was && was.text !== now.text && was.text !== null && now.text !== null) {
      events.push({ kind: "figure_changed", what, from: was.text, to: now.text, by: now.changed.by });
    }
  }
  const keys = (card: LiveCard | null) => (card?.stillToAgree ?? []).map((m) => m.key).join("|");
  if (keys(before) !== keys(after)) events.push({ kind: "still_to_agree", count: after.stillToAgree.length });
  if (after.status === "reading_back" && before?.status !== "reading_back") events.push({ kind: "read_back_started" });
  for (const party of ["seller", "buyer"] as Party[]) {
    const now = after.readBack?.[party] ?? null;
    if (now !== null && (before?.readBack?.[party] ?? null) !== now) events.push({ kind: "answer", party, yes: now });
  }
  if (before && before.status !== after.status) events.push({ kind: "status_changed", status: after.status });
  return events;
}

/** "₹30 above your floor" / "₹20 below your floor": for the seller's private strip. */
export function floorGapText(gap: number): string {
  if (gap === 0) return "At your floor";
  return `${formatINR(Math.abs(gap))} ${gap > 0 ? "above" : "below"} your floor`;
}
