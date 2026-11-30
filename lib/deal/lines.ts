// Setu's own words. Fixed templates, never the LLM, so every number is exact (SPEC 6.5, 7).
// Tamil still needs a native speaker's check. Other languages fall back to English for now.

import { GST_RATE } from "@/lib/catalogue";
import type { LanguageCode } from "@/lib/languages";
import { formatINR, formatNumber } from "./format";
import { computeTotals } from "./pricing";
import { getField, getLine } from "./state";
import type {
  Action, DealState, FieldRef, FieldValue, FreightPayer, GstMode, LineItem, MissingField, Price, PriceUnit, Quantity,
  TermName, Unit,
} from "./types";

interface Phrases {
  greeting: string;
  didntCatch: string;
  moveCloser: string;
  priceUnit: (prices: string) => string;
  implausibleUnit: (price: string, said: string, suggested: string) => string;
  quantityUnit: (quantity: string) => string;
  whichItem: string;
  missing: (field: string) => string;
  conflict: (from: string, to: string) => string;
  whatToChange: string;
  confirm: string;
  confirmed: string;
  turnLimit: string;
  floorNudge: (offer: string, floor: string, product: string) => string;
  notInCatalogue: (product: string) => string;
  and: string;
  units: Record<Unit, string>;
  price: (amount: string, unit: PriceUnit) => string;
  perUnit: Record<PriceUnit, string>;
  linePrice: (label: string, price: string) => string;
  lineQuantity: (label: string, quantity: string) => string;
  fields: Record<"items" | "product" | "size" | "quantity" | "price" | TermName, string>;
  days: (days: string) => string;
  credit: (days: string) => string;
  delivery: (days: string) => string;
  freight: Record<FreightPayer, string>;
  gst: Record<GstMode, string>;
  readBack: (items: string, subtotal: string, gst: string, terms: string) => string;
}

const GST_PERCENT = `${Math.round(GST_RATE * 100)}%`;

const HI_PER: Record<PriceUnit, string> = {
  per_box: "प्रति बॉक्स", per_kg: "प्रति किलो", per_packet: "प्रति पैकेट", per_piece: "प्रति नग",
};
const TA_PER: Record<PriceUnit, string> = {
  per_box: "பெட்டிக்கு", per_kg: "கிலோவுக்கு", per_packet: "பாக்கெட்டுக்கு", per_piece: "ஒன்றுக்கு",
};
const EN_PER: Record<PriceUnit, string> = {
  per_box: "per box", per_kg: "per kg", per_packet: "per packet", per_piece: "per piece",
};

const hi: Phrases = {
  greeting: "नमस्ते, मैं सेतु हूँ। यह कॉल AI से अनुवाद हो रही है और डील की बातें नोट की जाएँगी। शुरू करें?",
  didntCatch: "माफ़ कीजिए, एक बार फिर बोलिए?",
  moveCloser: "फ़ोन पास रखकर बोलिए।",
  priceUnit: (prices) => `${prices} — प्रति बॉक्स या प्रति किलो?`,
  implausibleUnit: (price, said, suggested) => `आपने ${price} ${said} कहा। क्या ${suggested} कहना था?`,
  quantityUnit: (quantity) => `${quantity} — बॉक्स या किलो?`,
  whichItem: "किस प्रोडक्ट और साइज़ की बात है?",
  missing: (field) => `${field} अभी तय नहीं हुआ है। क्या रखें?`,
  conflict: (from, to) => `पहले ${from} कहा था, अब ${to}। कौन सा फाइनल है?`,
  whatToChange: "क्या बदलना है?",
  confirm: "पक्का?",
  confirmed: "धन्यवाद, डील पक्की हो गई।",
  turnLimit: "डेमो की सीमा पूरी हो गई। सैंपल डील आज़माइए।",
  floorNudge: (offer, floor, product) => `${offer} आपकी न्यूनतम कीमत ${floor} से कम है (${product})`,
  notInCatalogue: (product) => `${product} आपके कैटलॉग में नहीं है, इसलिए न्यूनतम कीमत जाँची नहीं जा सकती`,
  and: " और ",
  units: { box: "बॉक्स", kg: "किलो", packet: "पैकेट", piece: "नग" },
  perUnit: HI_PER,
  price: (amount, unit) => `${amount} ${HI_PER[unit]}`,
  linePrice: (label, price) => `${label} ${price}`,
  lineQuantity: (label, quantity) => `${label}, ${quantity}`,
  fields: {
    items: "प्रोडक्ट", product: "प्रोडक्ट", size: "साइज़", quantity: "मात्रा", price: "रेट",
    creditDays: "क्रेडिट", freightPaidBy: "भाड़ा", deliveryDays: "डिलीवरी का समय", gst: "GST",
  },
  days: (days) => `${days} दिन`,
  credit: (days) => `क्रेडिट ${days} दिन`,
  delivery: (days) => `डिलीवरी ${days} दिन में`,
  // Named, not "your side": the same sentence must be true for whoever hears it.
  freight: { buyer: "भाड़ा खरीदार देगा", seller: "भाड़ा विक्रेता देगा" },
  gst: { extra: `GST ${GST_PERCENT} अलग`, inclusive: `GST ${GST_PERCENT} शामिल` },
  readBack: (items, subtotal, gst, terms) => `फाइनल शर्तें: ${items}। कुल ${subtotal}, ${gst}। ${terms}। पक्का?`,
};

const ta: Phrases = {
  greeting:
    "வணக்கம், நான் சேது. இந்த அழைப்பு AI மூலம் மொழிபெயர்க்கப்படுகிறது, ஒப்பந்த விவரங்கள் குறித்து வைக்கப்படும். தொடங்கலாமா?",
  didntCatch: "மன்னிக்கவும், மீண்டும் ஒருமுறை சொல்ல முடியுமா?",
  moveCloser: "போனை அருகில் வைத்துப் பேசுங்கள்.",
  priceUnit: (prices) => `${prices} — ஒரு பெட்டிக்கா அல்லது ஒரு கிலோவுக்கா?`,
  implausibleUnit: (price, said, suggested) => `${said} ${price} என்றீர்கள். ${suggested} என்று சொல்ல வந்தீர்களா?`,
  quantityUnit: (quantity) => `${quantity} — பெட்டியா அல்லது கிலோவா?`,
  whichItem: "எந்த பொருள், எந்த அளவு?",
  missing: (field) => `${field} இன்னும் முடிவாகவில்லை. என்ன வைக்கலாம்?`,
  conflict: (from, to) => `முன்பு ${from} என்றீர்கள், இப்போது ${to}. எது இறுதி?`,
  whatToChange: "எதை மாற்ற வேண்டும்?",
  confirm: "உறுதிப்படுத்துகிறீர்களா?",
  confirmed: "நன்றி, ஒப்பந்தம் உறுதியானது.",
  turnLimit: "டெமோ வரம்பு முடிந்தது. மாதிரி ஒப்பந்தத்தை முயற்சிக்கவும்.",
  floorNudge: (offer, floor, product) => `${offer} உங்கள் குறைந்தபட்ச விலை ${floor}-ஐ விடக் குறைவு (${product})`,
  notInCatalogue: (product) => `${product} உங்கள் பட்டியலில் இல்லை; குறைந்தபட்ச விலையைச் சரிபார்க்க முடியாது`,
  and: " மற்றும் ",
  units: { box: "பெட்டி", kg: "கிலோ", packet: "பாக்கெட்", piece: "எண்ணிக்கை" },
  perUnit: TA_PER,
  price: (amount, unit) => `${TA_PER[unit]} ${amount}`,
  linePrice: (label, price) => `${label} ${price}`,
  lineQuantity: (label, quantity) => `${label}, ${quantity}`,
  fields: {
    items: "பொருள்", product: "பொருள்", size: "அளவு", quantity: "எண்ணிக்கை", price: "விலை",
    creditDays: "கடன் நாட்கள்", freightPaidBy: "சரக்கு கட்டணம்", deliveryDays: "டெலிவரி நேரம்", gst: "GST",
  },
  days: (days) => `${days} நாள்`,
  credit: (days) => `கடன் ${days} நாள்`,
  delivery: (days) => `டெலிவரி ${days} நாளில்`,
  freight: { buyer: "சரக்கு கட்டணம் வாங்குபவர் செலுத்துவார்", seller: "சரக்கு கட்டணம் விற்பவர் செலுத்துவார்" },
  gst: { extra: `GST ${GST_PERCENT} தனி`, inclusive: `GST ${GST_PERCENT} உட்பட` },
  readBack: (items, subtotal, gst, terms) =>
    `இறுதி விதிமுறைகள்: ${items}. மொத்தம் ${subtotal}, ${gst}. ${terms}. உறுதிப்படுத்துகிறீர்களா?`,
};

const en: Phrases = {
  greeting: "Hello, I am Setu. AI is translating this call and the deal terms will be noted. Shall we start?",
  didntCatch: "Sorry, could you say that once more?",
  moveCloser: "Please hold the phone closer.",
  priceUnit: (prices) => `${prices} — per box or per kg?`,
  implausibleUnit: (price, said, suggested) => `You said ${price} ${said}. Did you mean ${suggested}?`,
  quantityUnit: (quantity) => `${quantity} — boxes or kg?`,
  whichItem: "Which product and size is that for?",
  missing: (field) => `${field} is not settled yet. What should it be?`,
  conflict: (from, to) => `You said ${from} before, and now ${to}. Which is final?`,
  whatToChange: "What should change?",
  confirm: "Do you confirm?",
  confirmed: "Thank you, the deal is confirmed.",
  turnLimit: "The demo limit is reached. Please try the sample deal.",
  floorNudge: (offer, floor, product) => `${offer} is below your floor price of ${floor} (${product})`,
  notInCatalogue: (product) => `${product} is not in your catalogue, so its floor price cannot be checked`,
  and: " and ",
  units: { box: "box", kg: "kg", packet: "packet", piece: "piece" },
  perUnit: EN_PER,
  price: (amount, unit) => `${amount} ${EN_PER[unit]}`,
  linePrice: (label, price) => `${label} at ${price}`,
  lineQuantity: (label, quantity) => `${label}, ${quantity}`,
  fields: {
    items: "Product", product: "Product", size: "Size", quantity: "Quantity", price: "Price",
    creditDays: "Credit", freightPaidBy: "Freight", deliveryDays: "Delivery time", gst: "GST",
  },
  days: (days) => `${days} days`,
  credit: (days) => `Credit ${days} days`,
  delivery: (days) => `delivery in ${days} days`,
  freight: { buyer: "freight paid by the buyer", seller: "freight paid by the seller" },
  gst: { extra: `GST ${GST_PERCENT} extra`, inclusive: `GST ${GST_PERCENT} included` },
  readBack: (items, subtotal, gst, terms) => `Final terms: ${items}. Total ${subtotal}, ${gst}. ${terms}. Do you confirm?`,
};

export function phrasesFor(language: LanguageCode): Phrases {
  if (language === "hi-IN") return hi;
  if (language === "ta-IN") return ta;
  return en;
}

export function lineLabel(line: LineItem): string {
  return [line.product, line.sizeMm ? `${line.sizeMm} mm` : null].filter(Boolean).join(" ") || "—";
}

/** "2.5 mm" is enough while every line is the same product. */
function shortLabel(state: DealState, line: LineItem): string {
  const oneProduct = state.lines.length > 1 && state.lines.every((entry) => entry.product === line.product);
  return oneProduct && line.sizeMm ? `${line.sizeMm} mm` : lineLabel(line);
}

export function renderValue(ref: FieldRef, value: FieldValue, language: LanguageCode): string {
  const t = phrasesFor(language);
  if ("term" in ref) {
    if (ref.term === "freightPaidBy") return t.freight[value as FreightPayer];
    if (ref.term === "gst") return t.gst[value as GstMode];
    return t.days(formatNumber(value as number));
  }
  if (ref.field === "price") {
    const { amount, unit } = value as Price;
    return unit ? t.price(formatINR(amount), unit) : formatINR(amount);
  }
  const { amount, unit } = value as Quantity;
  return unit ? `${formatNumber(amount)} ${t.units[unit]}` : formatNumber(amount);
}

function renderTerm(state: DealState, term: TermName, language: LanguageCode): string | null {
  const t = phrasesFor(language);
  const { value } = state.terms[term];
  if (value === null) return null;
  if (term === "creditDays") return t.credit(formatNumber(value as number));
  if (term === "deliveryDays") return t.delivery(formatNumber(value as number));
  return renderValue({ term }, value, language);
}

/** A held offer said again with its units, e.g. "2.5 mm பெட்டிக்கு ₹1,500, 3.15 mm பெட்டிக்கு ₹1,450." */
export function renderRefs(state: DealState, refs: FieldRef[], language: LanguageCode): string {
  const t = phrasesFor(language);
  const parts = refs.flatMap((ref) => {
    if ("term" in ref) return renderTerm(state, ref.term, language) ?? [];
    const { value } = getField(state, ref);
    if (value === null) return [];
    const label = shortLabel(state, getLine(state, ref.lineId));
    const shown = renderValue(ref, value, language);
    return ref.field === "price" ? t.linePrice(label, shown) : t.lineQuantity(label, shown);
  });
  return `${parts.join(", ")}${language === "hi-IN" ? "।" : "."}`;
}

/** Built only from the deal card. Throws if the deal is not complete enough to read out. */
export function renderReadBack(state: DealState, language: LanguageCode): string {
  const t = phrasesFor(language);
  const totals = computeTotals(state);
  if (!totals) throw new Error("Cannot read back an incomplete deal");
  const items = state.lines.map((line) =>
    [
      lineLabel(line),
      renderValue({ lineId: line.id, field: "quantity" }, line.quantity.value!, language),
      renderValue({ lineId: line.id, field: "price" }, line.price.value!, language),
    ].join(", "),
  );
  const terms = (["creditDays", "freightPaidBy", "deliveryDays"] as const)
    .map((term) => renderTerm(state, term, language))
    .filter(Boolean)
    .join(", ");
  return t.readBack(items.join("; "), formatINR(totals.subtotal), t.gst[state.terms.gst.value ?? "extra"], terms);
}

function renderMissing(state: DealState, missing: MissingField, language: LanguageCode): string {
  const { fields } = phrasesFor(language);
  if ("term" in missing) return fields[missing.term];
  if (!("lineId" in missing)) return fields.items;
  const label = lineLabel(getLine(state, missing.lineId));
  return label === "—" ? fields[missing.field] : `${label} ${fields[missing.field]}`;
}

/** The words for an action, in the language of whoever receives it. */
export function renderAction(state: DealState, action: Action, language: LanguageCode): string {
  const t = phrasesFor(language);
  switch (action.type) {
    case "deliver":
      return action.translation;
    case "deliver_resolved":
      return renderRefs(state, action.refs, language);
    case "didnt_catch":
      return action.repeated ? `${t.didntCatch} ${t.moveCloser}` : t.didntCatch;
    case "ask_price_unit":
      return t.priceUnit(action.prices.map(formatINR).join(t.and));
    case "ask_implausible_unit":
      return t.implausibleUnit(formatINR(action.price), t.perUnit[action.said], t.perUnit[action.suggested]);
    case "ask_quantity_unit":
      return t.quantityUnit(formatNumber(action.quantity));
    case "ask_which_item":
      return t.whichItem;
    case "ask_conflict":
      return t.conflict(renderValue(action.ref, action.from, language), renderValue(action.ref, action.to_value, language));
    case "ask_missing":
      return t.missing(renderMissing(state, action.missing, language));
    case "ask_confirm":
      return t.confirm;
    case "ask_what_to_change":
      return t.whatToChange;
    case "read_back":
      return renderReadBack(state, language);
    case "deal_confirmed":
      return t.confirmed;
    case "floor_nudge":
      return t.floorNudge(formatINR(action.offer), formatINR(action.floor), lineLabel(getLine(state, action.lineId)));
    case "not_in_catalogue":
      return t.notInCatalogue(lineLabel(getLine(state, action.lineId)));
  }
}
