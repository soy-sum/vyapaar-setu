// Checks what the interpreter claims against what was actually transcribed. The LLM may
// not add a unit or a number that nobody said: code decides, not the prompt.

import { catalogueNumbersIn } from "@/lib/catalogue";
import type { LanguageCode } from "@/lib/languages";
import { latinDigits, numbersIn, numbersStated, readable, readNumbers } from "./numbers";
import type { ExtractedItem, Extraction, PriceUnit, Unit } from "./types";

const edge = (words: string) => `(?<![\\p{L}\\p{M}])(?:${words})(?![\\p{L}\\p{M}])`;

// Indic words may carry endings (বক্সের, बॉक्सों), so they match as stems unless that is risky.
const UNIT_WORDS: Record<Unit, RegExp> = {
  box: new RegExp(
    `${edge("box|boxes|peti|petis|petiyan|dabba|dabbe|dibba|dibbe|khoka")}|बॉक्स|बाक्स|बक्स|डिब्ब|डब्ब|पेटी|पेटि|खोक|বক্স|বাক্স|পেটি|ডিব্ব|ਬਾਕਸ|ਡੱਬ|ਪੇਟੀ|ਪੇਟਿ|ಬಾಕ್ಸ್|ಬಾಕ್ಸ|ಪೆಟ್ಟಿಗೆ|ಡಬ್ಬ`, "giu"),
  kg: new RegExp(
    `(?<![\\p{L}\\p{M}])(?:kgs?|kilos?|kilograms?)(?![\\p{L}\\p{M}])|किलो|केजी|के\\.जी|কেজি|কিলো|ਕਿਲੋ|ਕੇਜੀ|ಕಿಲೋ|ಕೆಜಿ|ಕೆ\\.ಜಿ`, "giu"),
  packet: new RegExp(`${edge("packets?|pack|packs|pkt")}|पैकेट|पॅकेट|पाकीट|প্যাকেট|ਪੈਕੇਟ|ಪ್ಯಾಕೆಟ್`, "giu"),
  piece: new RegExp(`${edge("pieces?|pcs|pc|नग|ਨਗ")}|पीस|পিস|ਪੀਸ|ಪೀಸ್`, "giu"),
};

function count(pattern: RegExp, text: string): number {
  return text.match(pattern)?.length ?? 0;
}

function unitCounts(text: string): Record<Unit, number> {
  return {
    box: count(UNIT_WORDS.box, text),
    kg: count(UNIT_WORDS.kg, text),
    packet: count(UNIT_WORDS.packet, text),
    piece: count(UNIT_WORDS.piece, text),
  };
}

/** Every number the speaker may have said, including products and sizes named in words. */
function saidNumbers(text: string): Set<number> {
  return new Set([...numbersStated(text), ...catalogueNumbersIn(text)]);
}

/** The deal numbers one turn puts on the card. */
function cardNumbers({ items, terms }: Extraction): number[] {
  return [...items.flatMap((item) => [item.price, item.quantity]), terms.credit_days, terms.delivery_days].filter(
    (value): value is number => value !== null,
  );
}

/** "per box", "प्रति किलो": the unit of a price, whatever else was counted in it. */
function saysRateIn(unit: Unit, text: string): boolean {
  return new RegExp(`(?:(?<![\\p{L}\\p{M}])(?:per|prati|each|हर)|प्रति|प्रती|প্রতি|ਪ੍ਰਤੀ|ಪ್ರತಿ|/)\\s*(?:${UNIT_WORDS[unit].source})`, "iu").test(text);
}

function groundItem(item: ExtractedItem, units: Record<Unit, number>, priced: (unit: Unit) => boolean, said: Set<number>): ExtractedItem {
  const priceUnit = item.price_unit?.slice(4) as Unit | undefined;
  const keepPrice = priceUnit !== undefined && priced(priceUnit);
  // A product or size that was not said is left for the engine to work out or ask about.
  const code = Number(item.product_code?.match(/\d+/)?.[0]);
  return {
    ...item,
    product_code: item.product_code && said.has(code) ? item.product_code : null,
    size_mm: item.size_mm !== null && said.has(item.size_mm) ? item.size_mm : null,
    price_unit: keepPrice ? item.price_unit : null,
    quantity_unit: item.quantity_unit && units[item.quantity_unit] > 0 ? item.quantity_unit : null,
  };
}

/** Were the numbers for the card really said? */
export function cardNumbersMatch(extraction: Extraction, transcript: string): boolean {
  const text = latinDigits(transcript.normalize("NFC"));
  const said = saidNumbers(text);
  const unread = cardNumbers(extraction).filter((value) => !said.has(value));
  if (unread.length === 0) return true;
  // Some words could not be read. That may explain a value, but never excuse losing a figure
  // that was said in digits.
  if (readable(text)) return false;
  const card = new Set([...cardNumbers(extraction), ...sizesAndProducts(extraction)]);
  return numbersIn(text).every((value) => value < 100 || card.has(value));
}

function sizesAndProducts({ items }: Extraction): number[] {
  return items.flatMap((item) => [item.size_mm ?? 1, Number(item.product_code?.match(/\d+/)?.[0] ?? 1)]);
}

/**
 * Does the sentence for the other side carry the speaker's own numbers, with none added,
 * changed or dropped?
 */
export function translationKeepsNumbers(extraction: Extraction, transcript: string): boolean {
  const text = latinDigits(transcript.normalize("NFC"));
  const clear = readable(text);
  // "Once more" may become "1 বার", so a lone 1 is not evidence either way.
  const allowed = new Set([...saidNumbers(text), 1]);
  // Words that cannot be read must at least agree with the card.
  if (!clear) cardNumbers(extraction).forEach((value) => allowed.add(value));
  if (numbersIn(extraction.translation).some((value) => !allowed.has(value))) return false;
  const heard = new Set([...numbersStated(extraction.translation), ...catalogueNumbersIn(extraction.translation)]);
  // Everything said must survive: figures always, number words when they are plainly numbers.
  const needed = [...numbersIn(text).filter((value) => !partOfLarger(value, text)), ...readNumbers(text).firm];
  return needed.every((value) => value === 1 || heard.has(value));
}

/** The 1.5 in "1.5 lakh" is not a number of its own. */
function partOfLarger(value: number, text: string): boolean {
  return !readNumbers(text).numbers.includes(value);
}

/** Would a sentence built from this turn's card values include every number that was said? */
function cardCoversNumbers(extraction: Extraction, text: string): boolean {
  const { terms } = extraction;
  const covered = new Set<number>([
    1,
    ...cardNumbers(extraction),
    ...sizesAndProducts(extraction),
  ]);
  // "2 weeks" is on the card as 14 days.
  for (const days of [terms.credit_days, terms.delivery_days]) {
    if (days !== null) [days / 7, days / 30].forEach((value) => covered.add(value));
  }
  return [...readNumbers(text).firm, ...numbersIn(text).filter((value) => !partOfLarger(value, text))].every((value) => covered.has(value));
}

/** Letters and digits only, lower case: "Salt Lake, Kolkata" matches "salt lake kolkata". */
const squeeze = (value: string) => value.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");

export function groundExtraction(extraction: Extraction, transcript: string): Extraction {
  const text = latinDigits(transcript.normalize("NFC"));
  const units = unitCounts(text);
  const said = saidNumbers(text);
  // "300 box, 3.15 ka 1450": the only "box" belongs to the quantity, so the price has no unit.
  const counted = (unit: Unit) => extraction.items.filter((item) => item.quantity !== null && item.quantity_unit === unit).length;
  const priced = (unit: Unit) => units[unit] > 0 && (units[unit] > counted(unit) || saysRateIn(unit, text));
  let items = extraction.items.map((item) => groundItem(item, units, priced, said));

  // "Per box." on its own sometimes comes back with no items at all.
  const heard = (Object.keys(units) as Unit[]).filter((unit) => units[unit] > 0);
  if (extraction.intent === "clarification_answer" && items.length === 0 && heard.length === 1 && numbersIn(text).length === 0) {
    items = [{
      product_code: null, size_mm: null, quantity: null, quantity_unit: null, price: null,
      price_unit: `per_${heard[0]}` as PriceUnit, raw_number_text: "",
    }];
  }

  // A delivery place is kept only if it was said: the model may not supply one from the context or its own ideas.
  const place = extraction.terms.delivery_place;
  const placeSaid = place !== null && squeeze(text).includes(squeeze(place));
  const terms = placeSaid ? extraction.terms : { ...extraction.terms, delivery_place: null };

  const grounded: Extraction = { ...extraction, terms, translation: latinDigits(extraction.translation), items, numbers: "checked" };
  const askAgain = { ...grounded, llm_confidence: Math.min(grounded.llm_confidence, 0.4) };
  // A wrong number on the card cannot be corrected from the card.
  if (!cardNumbersMatch(grounded, text)) return askAgain;
  if (translationKeepsNumbers(grounded, text)) return grounded;
  // The translation is not spoken: the engine says the card's values instead, if they say it all.
  return cardCoversNumbers(grounded, text) ? { ...grounded, numbers: "corrected" } : askAgain;
}

const SCRIPT_OF: Record<LanguageCode, string> = {
  "en-IN": "Latin", "hi-IN": "Devanagari", "bn-IN": "Bengali", "pa-IN": "Gurmukhi", "mr-IN": "Devanagari", "kn-IN": "Kannada",
};

/** Is this written in the language's own script? Latin trade words (box, GST) are always fine. */
export function inScript(text: string, language: LanguageCode): boolean {
  const own = new RegExp(`\\p{Script=${SCRIPT_OF[language]}}`, "u");
  const letters = [...text].filter((char) => /\p{L}/u.test(char));
  if (letters.some((char) => !own.test(char) && !/\p{Script=Latin}/u.test(char))) return false;
  return letters.length === 0 || letters.some((char) => own.test(char)) || letters.length <= 8;
}
