// Turns engine actions into words, using the fixed templates in lib/i18n/setu-lines.ts.

import { CATALOGUE, GST_RATE } from "@/lib/catalogue";
import { LABELS } from "@/lib/i18n/labels";
import { fill, SETU_LINES } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";
import { formatINR, formatNumber } from "./format";
import { computeTotals, gstRateOf } from "./pricing";
import { getField, getLine } from "./state";
import type {
  Action, DealState, FieldRef, FieldValue, FreightPayer, GstMode, LineItem, MissingField, Party, Price, PriceUnit,
  Quantity, TermName,
} from "./types";

const PERCENT = `${Math.round(GST_RATE * 100)}%`;

export function lineLabel(line: LineItem): string {
  return [line.product, line.sizeMm ? `${line.sizeMm} mm` : null].filter(Boolean).join(" ") || "—";
}

/** "2.5 mm" is enough while every line is the same product. */
function shortLabel(state: DealState, line: LineItem): string {
  const oneProduct = state.lines.length > 1 && state.lines.every((entry) => entry.product === line.product);
  return oneProduct && line.sizeMm ? `${line.sizeMm} mm` : lineLabel(line);
}

function priceText(amount: number, unit: PriceUnit, language: LanguageCode): string {
  const t = SETU_LINES[language];
  return fill(t.price, { amount: formatINR(amount), unit: t.perUnit[unit] });
}

export function renderValue(ref: FieldRef, value: FieldValue, language: LanguageCode): string {
  const t = SETU_LINES[language];
  if ("term" in ref) {
    if (ref.term === "freightPaidBy") return (value as FreightPayer) === "buyer" ? t.freightBuyer : t.freightSeller;
    if (ref.term === "gst") return fill((value as GstMode) === "extra" ? t.gstExtra : t.gstIncluded, { percent: PERCENT });
    if (ref.term === "paymentTerms") return value === "advance" ? t.paymentAdvance : value === "on_delivery" ? t.paymentOnDelivery : t.fields.creditDays;
    if (ref.term === "deliveryPlace") return String(value);
    return fill(t.days, { days: formatNumber(value as number) });
  }
  if (ref.field === "price") {
    const { amount, unit } = value as Price;
    return unit ? priceText(amount, unit, language) : formatINR(amount);
  }
  const { amount, unit } = value as Quantity;
  return unit ? `${formatNumber(amount)} ${t.units[unit]}` : formatNumber(amount);
}

/** "1 box = 20 kg · 300 box = 6,000 kg": what a box holds, and what was ordered in the other unit. */
export function renderPacking(quantity: Quantity, boxKg: number | null, language: LanguageCode): string | null {
  const { units } = SETU_LINES[language];
  if (!boxKg || (quantity.unit !== "box" && quantity.unit !== "kg")) return null;
  const perBox = `1 ${units.box} = ${formatNumber(boxKg)} ${units.kg}`;
  const ordered = `${formatNumber(quantity.amount)} ${units[quantity.unit]}`;
  const boxes = quantity.amount / boxKg;
  const other = quantity.unit === "box"
    ? `${formatNumber(quantity.amount * boxKg)} ${units.kg}`
    : `${formatNumber(Math.round(boxes * 100) / 100)} ${units.box}`;
  const equals = quantity.unit === "kg" && Math.round(boxes * 100) !== boxes * 100 ? "≈" : "=";
  return `${perBox} · ${ordered} ${equals} ${other}`;
}

/** The sum behind a line's amount, so anyone can check it: "300 box × 20 kg × ₹78 per kg". */
export function renderSum(quantity: Quantity, price: Price, boxKg: number | null, language: LanguageCode): string {
  const { units } = SETU_LINES[language];
  const amount = renderValue({ lineId: "", field: "quantity" }, quantity, language);
  const rate = renderValue({ lineId: "", field: "price" }, price, language);
  const box = boxKg ? `${formatNumber(boxKg)} ${units.kg}` : "";
  if (box && quantity.unit === "box" && price.unit === "per_kg") return `${amount} × ${box} × ${rate}`;
  if (box && quantity.unit === "kg" && price.unit === "per_box") return `${amount} ÷ ${box} × ${rate}`;
  return `${amount} × ${rate}`;
}

/** A term as a phrase ("credit 30 days"). Freight is always named here, never "your side". */
export function renderTerm(term: TermName, value: FieldValue, language: LanguageCode): string {
  const t = SETU_LINES[language];
  if (term === "creditDays") return fill(t.credit, { days: formatNumber(value as number) });
  if (term === "deliveryDays") return fill(t.delivery, { days: formatNumber(value as number) });
  return renderValue({ term }, value, language);
}

/** A held offer said again with its units, e.g. "2.5 mm প্রতি বক্স ₹1,500, 3.15 mm প্রতি বক্স ₹1,450।" */
export function renderRefs(state: DealState, refs: FieldRef[], language: LanguageCode): string {
  const t = SETU_LINES[language];
  const parts = refs.flatMap((ref) => {
    const { value } = getField(state, ref);
    if (value === null) return [];
    if ("term" in ref) return renderTerm(ref.term, value, language);
    const label = shortLabel(state, getLine(state, ref.lineId));
    const shown = renderValue(ref, value, language);
    return ref.field === "price" ? fill(t.linePrice, { label, price: shown }) : fill(t.lineQuantity, { label, quantity: shown });
  });
  return parts.join(", ") + t.sentenceEnd;
}

/** "Rakesh accepts: E6013 2.5 mm at ₹140 per kg." From the card, in the listener's language. */
export function renderOfferAccepted(line: LineItem, language: LanguageCode): string {
  const t = SETU_LINES[language];
  const price = renderValue({ lineId: line.id, field: "price" }, line.price.value!, language);
  return fill(t.offerAccepted, { name: LABELS[language].names.seller, item: fill(t.linePrice, { label: lineLabel(line), price }) });
}

/** "GST 18% extra", with the deal's own rate when all its products share one (else no percent). */
function gstText(state: DealState, mode: GstMode, language: LanguageCode): string {
  const t = SETU_LINES[language];
  const rates = [...new Set(state.lines.map((line) => Math.round(gstRateOf(line, state.gstRates) * 10000) / 100))];
  const percent = rates.length === 1 ? `${rates[0]}%` : "";
  // Without a percent, tidy what the template leaves: "GST  extra" and "GST (included)" with no rate.
  return fill(mode === "extra" ? t.gstExtra : t.gstIncluded, { percent }).replace(/\(\s*\)/g, "").replace(/\s+/g, " ").trim();
}

/** Built only from the deal card, for one listener. Throws if the deal is incomplete. */
export function renderReadBack(state: DealState, language: LanguageCode, listener: Party): string {
  const t = SETU_LINES[language];
  const totals = computeTotals(state);
  const { creditDays, freightPaidBy, deliveryDays, gst, paymentTerms, deliveryPlace } = state.terms;
  // Payment: advance or on delivery stand for themselves; otherwise it is days of credit.
  const payment = paymentTerms.value === "advance" || paymentTerms.value === "on_delivery" ? renderTerm("paymentTerms", paymentTerms.value, language) : null;
  if (!totals || (payment === null && creditDays.value === null) || freightPaidBy.value === null || deliveryDays.value === null) {
    throw new Error("Cannot read back an incomplete deal");
  }
  const delivery = renderTerm("deliveryDays", deliveryDays.value, language);
  const items = state.lines.map((line) =>
    fill(t.readBackItem, {
      product: lineLabel(line),
      quantity: renderValue({ lineId: line.id, field: "quantity" }, line.quantity.value!, language),
      price: renderValue({ lineId: line.id, field: "price" }, line.price.value!, language),
    }),
  );
  return fill(t.readBack, {
    items: items.join("; "),
    subtotal: formatINR(totals.subtotal),
    gst: gstText(state, gst.value ?? "extra", language),
    credit: payment ?? renderTerm("creditDays", creditDays.value!, language),
    // "Your side" is only true for whoever pays, so the other listener hears who does.
    freight: freightPaidBy.value === listener ? t.freightYou : renderTerm("freightPaidBy", freightPaidBy.value, language),
    delivery: deliveryPlace.value ? fill(t.deliveryTo, { delivery, place: deliveryPlace.value }) : delivery,
    ending: t.readBackEnding,
  });
}

export function renderMissing(state: DealState, missing: MissingField, language: LanguageCode): string {
  const { fields } = SETU_LINES[language];
  if ("term" in missing) return fields[missing.term];
  if (!("lineId" in missing)) return fields.items;
  const label = lineLabel(getLine(state, missing.lineId));
  return label === "—" ? fields[missing.field] : `${label} ${fields[missing.field]}`;
}

export function renderFloorNudge(offer: number, floor: number, line: LineItem, language: LanguageCode): string {
  return fill(SETU_LINES[language].floorNudge, {
    offer: formatINR(offer), floor: formatINR(floor), product: lineLabel(line),
  });
}

/** Products said the way Setu knows them, as examples in a second ask ("for example E6013 2.5 mm"). */
const CATALOGUE_OPTIONS = CATALOGUE.map((item) => `${item.grade} ${item.sizeMm} mm`).join(", ");

/** The words for an action, in the language of whoever receives it. */
export function renderAction(state: DealState, action: Action, language: LanguageCode): string {
  const t = SETU_LINES[language];
  // A question asked again is put in other words (13 Dec): never repeated word for word.
  const ask = (a: { attempt?: number }) => ((a.attempt ?? 1) >= 2 ? { ...t, ...t.again } : t);
  switch (action.type) {
    case "deliver":
      return action.translation;
    case "deliver_resolved":
    case "deliver_corrected":
      return renderRefs(state, action.refs, language);
    case "didnt_catch":
      return action.repeated ? `${t.didntCatch} ${t.moveCloser}` : t.didntCatch;
    case "ask_price_unit":
      return fill(ask(action).unitAmbiguity, { p: action.prices.map(formatNumber).join(`${t.and}₹`) });
    case "ask_implausible_unit":
      return fill(ask(action).implausibleUnit, {
        said: priceText(action.price, action.said, language),
        suggested: priceText(action.price, action.suggested, language),
      });
    case "ask_quantity_unit":
      return fill(ask(action).quantityUnit, { quantity: formatNumber(action.quantity) });
    case "ask_which_item":
      return fill(ask(action).whichItem, { options: CATALOGUE_OPTIONS });
    case "ask_conflict":
      return fill(ask(action).conflict, {
        old: renderValue(action.ref, action.from, language),
        new: renderValue(action.ref, action.to_value, language),
      });
    case "ask_missing": {
      // Phone calls ask these in plain words ("GST अलग या शामिल?"); the browser demo never asks them.
      const missing = action.missing;
      const q = ask(action);
      if ("term" in missing && missing.term === "gst") return q.gstQuestion;
      if ("term" in missing && missing.term === "paymentTerms") return q.paymentQuestion;
      if ("term" in missing && missing.term === "deliveryPlace") return q.placeQuestion;
      // An unmatched product (phone calls): the seller picks it on her card, or says it.
      if ("lineId" in missing && missing.field === "product") {
        const line = getLine(state, missing.lineId);
        if (line.unmatched && line.product) return fill(q.pickProduct, { said: line.product, options: CATALOGUE_OPTIONS });
      }
      return fill(q.missingField, { field: renderMissing(state, missing, language) });
    }
    case "ask_confirm":
      return t.readBackEnding;
    case "ask_what_to_change":
      return t.whatToChange;
    case "read_back":
      return renderReadBack(state, language, action.to);
    case "deal_confirmed":
      return t.confirmed;
    case "floor_nudge":
      return renderFloorNudge(action.offer, action.floor, getLine(state, action.lineId), language);
    case "not_in_catalogue":
      return fill(t.notInCatalogue, { product: lineLabel(getLine(state, action.lineId)) });
  }
}
