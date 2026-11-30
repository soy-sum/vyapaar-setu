// Checks what the interpreter claims against what was actually transcribed. The LLM may
// not add a unit or a number that nobody said: code decides, not the prompt.

import type { LanguageCode } from "@/lib/languages";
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

/** "per", "each" and the ways of saying a rate. */
const RATE_WORDS = new RegExp(`${edge("per|prati|each|ka rate")}|प्रति|प्रती|हर |প্রতি|ਪ੍ਰਤੀ|ಪ್ರತಿ|/\\s*(?:box|kg)`, "giu");

/** Thousands and fractions in words: "dhai hazaar" cannot be compared digit for digit. */
const MULTIPLIER_WORDS = new RegExp(
  `${edge("hundred|thousand|lakh|lac|sau|so|hazaar|hazar|hajar|dhai|sava|sawa|dedh|paune|saadhe|sadhe")}|सौ|हज़ार|हजार|लाख|ढाई|सवा|डेढ़|पौने|साढ़े|শো|শ |হাজার|লাখ|লক্ষ|আড়াই|সোয়া|দেড়|সাড়ে|ਸੌ|ਹਜ਼ਾਰ|ਲੱਖ|ਢਾਈ|ਸਵਾ|शे|हजार|अडीच|ನೂರ|ಸಾವಿರ|ಲಕ್ಷ`, "iu");

const ZEROS = [0x0966, 0x09e6, 0x0a66, 0x0ce6]; // Devanagari, Bengali, Gurmukhi, Kannada

/** Any Indian script's digits as 0-9, so both sides see and hear the same figures. */
export function latinDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, (digit) => {
    const code = digit.codePointAt(0)!;
    const zero = ZEROS.find((start) => code >= start && code <= start + 9);
    return zero === undefined ? digit : String(code - zero);
  });
}

export function numbersIn(text: string): number[] {
  const plain = latinDigits(text).replace(/(\d),(?=\d{2,3}(?:\D|$)|\d{2},)/g, "$1");
  return (plain.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
}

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

function groundItem(item: ExtractedItem, units: Record<Unit, number>, saysRate: boolean): ExtractedItem {
  const priceUnit = item.price_unit?.slice(4) as Unit | undefined;
  let keepPrice = priceUnit !== undefined && units[priceUnit] > 0;
  // "300 box, rate 1450": the only "box" belongs to the quantity.
  const shared = item.quantity !== null && item.price !== null && item.quantity_unit === priceUnit;
  if (keepPrice && shared && units[priceUnit!] < 2 && !saysRate) keepPrice = false;
  return {
    ...item,
    price_unit: keepPrice ? item.price_unit : null,
    quantity_unit: item.quantity_unit && units[item.quantity_unit] > 0 ? item.quantity_unit : null,
  };
}

/** Large numbers must be in the transcript, when the transcript writes its numbers as digits. */
function numbersMatch(items: ExtractedItem[], transcript: string): boolean {
  const said = numbersIn(transcript);
  if (said.length === 0 || MULTIPLIER_WORDS.test(transcript)) return true;
  return items.every((item) =>
    [item.price, item.quantity].every((value) => value === null || value < 100 || said.includes(value)),
  );
}

export function groundExtraction(extraction: Extraction, transcript: string): Extraction {
  const text = latinDigits(transcript.normalize("NFC"));
  const units = unitCounts(text);
  const saysRate = count(RATE_WORDS, text) > 0;
  let items = extraction.items.map((item) => groundItem(item, units, saysRate));

  // "Per box." on its own sometimes comes back with no items at all.
  const heard = (Object.keys(units) as Unit[]).filter((unit) => units[unit] > 0);
  if (extraction.intent === "clarification_answer" && items.length === 0 && heard.length === 1 && numbersIn(text).length === 0) {
    items = [{
      product_code: null, size_mm: null, quantity: null, quantity_unit: null, price: null,
      price_unit: `per_${heard[0]}` as PriceUnit, raw_number_text: "",
    }];
  }

  return {
    ...extraction,
    translation: latinDigits(extraction.translation),
    items,
    // A number nobody said means the turn was misread: ask for it again.
    llm_confidence: numbersMatch(items, text) ? extraction.llm_confidence : Math.min(extraction.llm_confidence, 0.4),
  };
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
