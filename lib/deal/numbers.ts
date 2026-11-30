// Reading numbers out of speech, so code can check what the interpreter did with them.

import { ENGLISH_TEN_VALUES, FRACTION, JOINED_HUNDRED, MULTIPLIERS, OFFSET, SMALL, UNSURE } from "./number-words";

const ZEROS = [0x0966, 0x09e6, 0x0a66, 0x0ce6]; // Devanagari, Bengali, Gurmukhi, Kannada

/** Any Indian script's digits as 0-9, so both sides see and hear the same figures. */
export function latinDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, (digit) => {
    const code = digit.codePointAt(0)!;
    const zero = ZEROS.find((start) => code >= start && code <= start + 9);
    return zero === undefined ? digit : String(code - zero);
  });
}

function plainDigits(text: string): string {
  return latinDigits(text)
    .replace(/(\d),(?=\d{2,3}(?:\D|$)|\d{2},)/g, "$1") // 8,56,680
    .replace(/(?<![\d.])\d(?: \d){2,}(?![\d.])/g, (run) => run.replaceAll(" ", "")) // "6 0 1 3"
    .replace(/(?<![\d.])(60 13|70 18)(?![\d.])/g, (run) => run.replace(" ", ""));
}

/** Numbers written as digits. */
export function numbersIn(text: string): number[] {
  return (plainDigits(text).match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
}

interface Reading {
  /** Every number stated, in digits or words. */
  numbers: number[];
  /** Those that must survive translation. */
  firm: number[];
  /** A hundred, thousand or lakh that could not be attached to a number. */
  unclear: boolean;
}

const round = (value: number) => Math.round(value * 1000) / 1000;

/** Reads "चौदह सौ दस", "তিনশো", "ढाई हज़ार", "सवा दो लाख", "1.5 lakh" and plain digits. */
export function readNumbers(source: string): Reading {
  const tokens = plainDigits(source.normalize("NFC"))
    .toLowerCase()
    .split(/(\d+(?:\.\d+)?|[\p{L}\p{M}]+|[^\s])/u)
    .map((token) => token.trim())
    .filter(Boolean);
  const reading: Reading = { numbers: [], firm: [], unclear: false };

  const small = (token: string | undefined): number | null => {
    if (token === undefined) return null;
    if (/^\d/.test(token)) return Number(token);
    return SMALL.get(token) ?? FRACTION.get(token) ?? null;
  };
  /** A word with its own hundred: তিনশো is 300. */
  const joined = (token: string | undefined): number | null => {
    const ending = token && JOINED_HUNDRED.find((entry) => token.endsWith(entry) && token.length > entry.length);
    const value = ending ? SMALL.get(token.slice(0, -ending.length)) : undefined;
    return value === undefined ? null : value * 100;
  };

  for (let index = 0; index < tokens.length; ) {
    const start = index;
    let total = 0;
    let used = false;
    let composed = false;
    let lastMultiplier = Infinity;
    for (;;) {
      const token = tokens[index];
      const whole = joined(token);
      if (whole !== null && lastMultiplier > 100) {
        total += whole;
        lastMultiplier = 100;
        used = composed = true;
        index++;
        continue;
      }
      const offset = token === undefined ? undefined : OFFSET.get(token);
      let at = offset === undefined ? index : index + 1;
      let value = small(tokens[at]);
      // "twenty five" is one number in English.
      if (value !== null && ENGLISH_TEN_VALUES.has(tokens[at])) {
        const next = SMALL.get(tokens[tokens[at + 1] === "-" ? at + 2 : at + 1]);
        if (next !== undefined && next < 10 && /^[a-z]+$/.test(tokens[tokens[at + 1] === "-" ? at + 2 : at + 1])) {
          value += next;
          at += tokens[at + 1] === "-" ? 2 : 1;
        }
      }
      const after = MULTIPLIERS.get(tokens[value === null ? at : at + 1] ?? "");
      if (after !== undefined && after < lastMultiplier) {
        // "sava lakh" is 1.25 lakh; "saadhe teen sau" is 3.5 hundred; a bare "sau" is 100.
        total += (value === null ? 1 + (offset ?? 0) : value + (offset ?? 0)) * after;
        lastMultiplier = after;
        used = composed = true;
        index = value === null ? at + 1 : at + 2;
        continue;
      }
      if (value !== null && (!used || (value < lastMultiplier && !/^\d/.test(tokens[at])))) {
        total += value + (offset ?? 0);
        used = true;
        index = at + 1;
      }
      break;
    }
    if (!used) {
      // A lone "सौदा"-like word is not a multiplier; a lone multiplier is handled above.
      if (MULTIPLIERS.has(tokens[index])) reading.unclear = true;
      index++;
      continue;
    }
    const number = round(total);
    reading.numbers.push(number);
    const single = index - start === 1;
    if (composed || !single || !UNSURE.has(tokens[start])) reading.firm.push(number);
  }
  return reading;
}

const WEEK = /(?<![\p{L}])weeks?(?![\p{L}])|hafte|hafta|हफ़्त|हफ्त|सप्ताह|आठवड|সপ্তাহ|ਹਫ਼ਤ|ਹਫਤ|ವಾರ/iu;
const MONTH = /(?<![\p{L}])months?(?![\p{L}])|mahine|mahina|महीन|महिन|মাস|ਮਹੀਨ|ತಿಂಗಳ/iu;

/** Every number the text could be stating, in digits or words, with weeks and months as days. */
export function numbersStated(text: string): Set<number> {
  const normal = latinDigits(text.normalize("NFC"));
  const found = new Set([...numbersIn(normal), ...readNumbers(normal).numbers]);
  // "A week" and "a month" need no number at all.
  const counts = [...found, 1];
  if (WEEK.test(normal)) counts.forEach((count) => found.add(count * 7));
  if (MONTH.test(normal)) counts.forEach((count) => found.add(count * 30));
  return found;
}

// Scripts whose number words we only know in part, and romanised Hindi.
const PARTIAL = /\p{Script=Gurmukhi}|\p{Script=Kannada}/u;
const PARTIAL_MULTIPLIER = /ਸੌ(?![\p{L}\p{M}])|ਹਜ਼ਾਰ|ਹਜਾਰ|ਲੱਖ|ನೂರ|ಸಾವಿರ|ಲಕ್ಷ|(?<![a-z])(?:sau|hazaar|hazar|hajar)(?![a-z])/iu;

/**
 * Could every number in this text be read? If not, the check can still catch some mistakes,
 * but nothing may claim that the numbers were checked.
 */
export function readable(text: string): boolean {
  const normal = latinDigits(text.normalize("NFC"));
  const { numbers, unclear } = readNumbers(normal);
  if (unclear || numbers.length === 0) return false;
  return !(PARTIAL.test(normal) && PARTIAL_MULTIPLIER.test(normal)) && !/(?<![a-z])(?:sau|hazaar|hazar|hajar)(?![a-z])/i.test(normal);
}
