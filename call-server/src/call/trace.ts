// "Behind the call" (13 Dec): builds one turn's trace from what the turn already produced (the
// deal before and after, the engine's actions, the AI's proposal and the transcript). Reads
// only: it never changes the deal or what anyone hears. Seller-only data (her floor) is marked.

import { renderTerm, renderValue, lineLabel } from "@/lib/deal/lines";
import { missingFields } from "@/lib/deal/state";
import { numbersStated } from "@/lib/deal/numbers";
import type { Action as DealAction, DealState, Extraction, FieldRef, FieldValue, TermName } from "@/lib/deal/types";
import type { TraceCheck, TraceSpoken, TraceTerm, TurnTrace } from "@/lib/finale/trace";
import type { LanguageCode } from "@/lib/languages";
import type { Leg } from "../telephony.js";
import type { Output } from "./coordinator.js";

const EN = "en-IN";
const TERM_LABEL: Record<TermName, string> = {
  creditDays: "Credit", freightPaidBy: "Freight", deliveryDays: "Delivery", gst: "GST", paymentTerms: "Payment", deliveryPlace: "Delivery place",
};

function refLabel(state: DealState, ref: FieldRef): string {
  if ("term" in ref) return TERM_LABEL[ref.term];
  const line = state.lines.find((l) => l.id === ref.lineId);
  return `${line ? lineLabel(line) : "Item"} ${ref.field === "price" ? "price" : "quantity"}`;
}

const valueText = (ref: FieldRef, value: FieldValue) =>
  "term" in ref ? renderTerm(ref.term, value, EN) : renderValue(ref, value, EN);

/** The AI's proposal in plain words (not yet trusted). */
export function proposedTerms(extraction: Extraction): TraceTerm[] {
  const terms: TraceTerm[] = [];
  for (const item of extraction.items) {
    const what = [item.product_code, item.size_mm ? `${item.size_mm} mm` : null].filter(Boolean).join(" ") || "Item";
    if (item.quantity !== null) terms.push({ what: `${what} quantity`, value: `${item.quantity}${item.quantity_unit ? ` ${item.quantity_unit}` : " (no unit)"}` });
    if (item.price !== null) terms.push({ what: `${what} price`, value: `₹${item.price}${item.price_unit ? ` ${item.price_unit.replace("_", " ")}` : " (no unit)"}` });
  }
  const t = extraction.terms;
  if (t.credit_days !== null) terms.push({ what: "Credit", value: `${t.credit_days} days` });
  if (t.freight_paid_by) terms.push({ what: "Freight", value: `paid by ${t.freight_paid_by}` });
  if (t.delivery_days !== null) terms.push({ what: "Delivery", value: `${t.delivery_days} days` });
  if (t.gst) terms.push({ what: "GST", value: t.gst });
  if (t.payment_terms) terms.push({ what: "Payment", value: t.payment_terms.replace("_", " ") });
  if (t.delivery_place) terms.push({ what: "Delivery place", value: t.delivery_place });
  return terms;
}

/** Where each spoken line came from: the AI's (checked) translation, our templates, or a fixed phrase. */
export function spokenFrom(actions: DealAction[], render: (actions: DealAction[]) => Output[]): TraceSpoken[] {
  const spoken: TraceSpoken[] = [];
  for (const action of actions) {
    const source: TraceSpoken["source"] = action.type === "deliver" ? "ai" : "template";
    for (const out of render([action])) {
      if ("text" in out) spoken.push({ leg: out.leg, text: out.text, source, ...(out.private ? { private: true } : {}) });
    }
  }
  return spoken;
}

export interface TraceInput {
  turnId: number;
  seq: number | null;
  speaker: Leg;
  language: LanguageCode;
  transcript: string;
  before: DealState;
  after: DealState;
  actions: DealAction[];
  extraction: Extraction;
  proposal: Extraction | null;
  spoken: TraceSpoken[];
}

/** Everything but the interpreter and timings (the session adds those). */
export function buildTrace(input: TraceInput): Omit<TurnTrace, "interpreter" | "timing" | "heard"> & { heard: { text: string } } {
  const { before, after, actions, extraction, proposal, speaker, transcript } = input;
  const checks: TraceCheck[] = [];
  const said = numbersStated(transcript);
  let overrode = false;

  // Numbers: every figure the AI put on the card must be in what was said.
  for (const item of extraction.items) {
    for (const n of [item.quantity, item.price]) {
      if (n === null) continue;
      checks.push(said.has(n)
        ? { kind: "numbers", status: "ok", reason: `${n} matched "${item.raw_number_text || transcript.slice(0, 40)}"` }
        : { kind: "numbers", status: "fail", reason: `${n} not found in what was said` });
    }
  }
  for (const n of [extraction.terms.credit_days, extraction.terms.delivery_days]) {
    if (n !== null) checks.push(said.has(n) ? { kind: "numbers", status: "ok", reason: `${n} days matched the words` } : { kind: "numbers", status: "fail", reason: `${n} days not found in what was said` });
  }
  if (extraction.numbers === "corrected") {
    overrode = true;
    checks.push({ kind: "numbers", status: "fail", reason: "The AI's translation changed a number: it was not spoken; Setu spoke the card's figures instead" });
  }
  // Units the AI added that were not said, removed by our grounding.
  for (const [i, p] of (proposal?.items ?? []).entries()) {
    const kept = extraction.items[i];
    if (p.price_unit && kept && !kept.price_unit) {
      overrode = true;
      checks.push({ kind: "unit", status: "fail", reason: `Unit "${p.price_unit.replace("_", " ")}" removed: not said` });
    }
    if (p.quantity_unit && kept && !kept.quantity_unit) {
      overrode = true;
      checks.push({ kind: "unit", status: "fail", reason: `Unit "${p.quantity_unit}" removed: not said` });
    }
  }

  // Units asked, or passed on as said after two asks.
  for (const a of actions) {
    if (a.type === "ask_price_unit" || a.type === "ask_quantity_unit" || a.type === "ask_implausible_unit") {
      overrode = true;
      checks.push({ kind: "unit", status: "warn", reason: `Asked the ${speaker} for the unit${(a.attempt ?? 1) > 1 ? ` (ask ${a.attempt}, other words)` : ""}` });
    }
  }
  const hadTwoAsks = before.pending.some((p) => p.party === speaker && (p.asks ?? 0) >= 2);
  if (hadTwoAsks && !after.pending.some((p) => p.party === speaker) && actions.some((a) => a.type === "deliver")) {
    checks.push({ kind: "unit", status: "warn", reason: "Passed on as said after 2 asks; the card keeps it unclear" });
  }
  if (extraction.items.some((i) => (i.price !== null && i.price_unit) || (i.quantity !== null && i.quantity_unit)) && !checks.some((c) => c.kind === "unit")) {
    checks.push({ kind: "unit", status: "ok", reason: "Units said" });
  }

  // Products.
  const touched = new Set(after.history.slice(before.history.length).flatMap((h) => ("lineId" in h.ref ? [h.ref.lineId] : [])));
  for (const line of after.lines.filter((l) => touched.has(l.id) || !before.lines.some((b) => b.id === l.id))) {
    checks.push(line.unmatched
      ? { kind: "product", status: "warn", reason: `"${line.product ?? "?"}" waits for the seller to pick` }
      : { kind: "product", status: "ok", reason: `${lineLabel(line)} matched` });
  }

  // Below the floor: the seller's eyes only.
  for (const a of actions) {
    if (a.type === "floor_nudge") checks.push({ kind: "floor", status: "warn", reason: `₹${a.offer} is below the floor ₹${a.floor} (told to the seller only)`, private: true });
  }

  // Held back from the other side until clear.
  if (!before.held[speaker] && after.held[speaker]) {
    overrode = true;
    checks.push({ kind: "held", status: "warn", reason: `Held from the ${speaker === "seller" ? "buyer" : "seller"} until it is clear` });
  }

  // Changed terms: old → new, who.
  const accepted: TraceTerm[] = [];
  for (const h of after.history.slice(before.history.length)) {
    accepted.push({ what: refLabel(after, h.ref), value: valueText(h.ref, h.to) });
    if (h.from !== null) checks.push({ kind: "change", status: "info", reason: `${refLabel(after, h.ref)}: ${valueText(h.ref, h.from)} → ${valueText(h.ref, h.to)} (${h.by})` });
  }

  // The read-back gate.
  if (actions.some((a) => a.type === "read_back")) checks.push({ kind: "readback", status: "ok", reason: "All terms agreed: read back to both" });
  else if (after.closingBy) {
    const missing = missingFields(after);
    if (missing.length) {
      checks.push({ kind: "readback", status: "info", reason: `Read-back waits for: ${missing.map((m) => ("term" in m ? TERM_LABEL[m.term] : "lineId" in m ? m.field : "items")).join(", ")}` });
    }
  }

  return {
    turnId: input.turnId,
    seq: input.seq,
    speaker,
    language: input.language,
    heard: { text: transcript },
    proposed: proposal ? { intent: proposal.intent, confidence: proposal.llm_confidence, terms: proposedTerms(proposal) } : null,
    accepted,
    checks,
    spoken: input.spoken,
    overrode: overrode || checks.some((c) => c.status === "fail"),
    at: new Date().toISOString(),
  };
}
