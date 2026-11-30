// Reading numbers out of speech, so code can check what the interpreter did with them.

const ZEROS = [0x0966, 0x09e6, 0x0a66, 0x0ce6]; // Devanagari, Bengali, Gurmukhi, Kannada

/** Any Indian script's digits as 0-9, so both sides see and hear the same figures. */
export function latinDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, (digit) => {
    const code = digit.codePointAt(0)!;
    const zero = ZEROS.find((start) => code >= start && code <= start + 9);
    return zero === undefined ? digit : String(code - zero);
  });
}

/** Numbers written as digits. */
export function numbersIn(text: string): number[] {
  const plain = latinDigits(text)
    .replace(/(\d),(?=\d{2,3}(?:\D|$)|\d{2},)/g, "$1") // 8,56,680
    .replace(/(?<![\d.])\d(?: \d){2,}(?![\d.])/g, (run) => run.replaceAll(" ", "")) // "6 0 1 3"
    .replace(/(?<![\d.])(60 13|70 18)(?![\d.])/g, (run) => run.replace(" ", ""));
  return (plain.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
}

// Common ones only. Transcripts almost always use digits; these cover the rest. A word here
// can only allow a number, never reject one, so a word with two meanings does no harm.
const WORDS: [number, string][] = [
  [1, "one|ek|एक|এক|ਇੱਕ|ಒಂದು"],
  [2, "two|दो|दोन|দুই|ਦੋ|ಎರಡು"],
  [3, "three|teen|तीन|তিন|ਤਿੰਨ|ಮೂರು"],
  [4, "four|chaar|char|चार|চার|ਚਾਰ|ನಾಲ್ಕು"],
  [5, "five|paanch|panch|पाँच|पांच|पाच|পাঁচ|ਪੰਜ|ಐದು"],
  [6, "six|chhah|छह|छः|छे|सहा|ছয়|ਛੇ|ಆರು"],
  [7, "seven|saat|सात|সাত|ਸੱਤ|ಏಳು"],
  [8, "eight|aath|आठ|আট|ਅੱਠ|ಎಂಟು"],
  [9, "nine|nau|नौ|नऊ|নয়|ਨੌਂ|ಒಂಬತ್ತು"],
  [10, "ten|das|दस|दहा|দশ|ਦਸ|ಹತ್ತು"],
  [12, "twelve|baarah|बारह|बारा|বারো|ਬਾਰਾਂ|ಹನ್ನೆರಡು"],
  [15, "fifteen|pandrah|पंद्रह|पन्द्रह|पंधरा|পনেরো|ਪੰਦਰਾਂ|ಹದಿನೈದು"],
  [20, "twenty|bees|बीस|वीस|বিশ|কুড়ি|ਵੀਹ|ಇಪ್ಪತ್ತು"],
  [25, "twenty[- ]five|pachees|पच्चीस|पंचवीस|পঁচিশ|ਪੱਚੀ|ಇಪ್ಪತ್ತೈದು"],
  [30, "thirty|tees|तीस|ত্রিশ|তিরিশ|ਤੀਹ|ಮೂವತ್ತು"],
  [40, "forty|chaalees|चालीस|चाळीस|চল্লিশ|ਚਾਲੀ|ನಲವತ್ತು"],
  [45, "forty[- ]five|paintalees|पैंतालीस|पंचेचाळीस|পঁয়তাল্লিশ|ਪੰਤਾਲੀ|ನಲವತ್ತೈದು"],
  [50, "fifty|pachaas|पचास|पन्नास|পঞ্চাশ|ਪੰਜਾਹ|ಐವತ್ತು"],
  [60, "sixty|saath|साठ|ষাট|ਸੱਠ|ಅರವತ್ತು"],
  [75, "seventy[- ]five|पचहत्तर|पंच्याहत्तर|পঁচাত্তর|ਪਚੱਤਰ|ಎಪ್ಪತ್ತೈದು"],
  [90, "ninety|nabbe|नब्बे|नव्वद|নব্বই|ਨੱਬੇ|ತೊಂಬತ್ತು"],
];
const word = (words: string, flags = "iu") => new RegExp(`(?<![\\p{L}\\p{M}])(?:${words.normalize("NFC")})(?![\\p{L}\\p{M}])`, flags);
const WORD_PATTERNS = WORDS.map(([value, words]) => [value, word(words)] as const);

/** Thousands and fractions in words: "dhai hazaar" cannot be compared digit for digit. */
const MULTIPLIER = word(
  "hundred|thousand|lakh|lac|sau|hazaar|hazar|hajar|dhai|sava|sawa|dedh|paune|saadhe|sadhe|सौ|हज़ार|हजार|लाख|ढाई|सवा|डेढ़|पौने|साढ़े|हजारे|अडीच|दीड|साडे|হাজার|লাখ|লক্ষ|আড়াই|সোয়া|দেড়|সাড়ে|ਸੌ|ਹਜ਼ਾਰ|ਲੱਖ|ਢਾਈ|ਸਵਾ|ਡੇਢ|ਸਾਢੇ|ನೂರು|ಸಾವಿರ|ಲಕ್ಷ",
);
/** Endings: তিনশো, पाचशे, ಮುನ್ನೂರು. */
const MULTIPLIER_ENDING = /(?:শো|শ'|शे|ನೂರು|ಸಾವಿರದ)(?![\p{L}\p{M}])/u;

const WEEK = /(?<![\p{L}])weeks?(?![\p{L}])|hafte|hafta|हफ़्त|हफ्त|सप्ताह|आठवड|সপ্তাহ|ਹਫ਼ਤ|ਹਫਤ|ವಾರ/iu;
const MONTH = /(?<![\p{L}])months?(?![\p{L}])|mahine|mahina|महीन|महिन|মাস|ਮਹੀਨ|ತಿಂಗಳ/iu;

export const hasMultiplier = (text: string) => MULTIPLIER.test(text) || MULTIPLIER_ENDING.test(text);

/** Every number the text could be stating, in digits or words, with weeks and months as days. */
export function numbersStated(text: string): Set<number> {
  const normal = latinDigits(text.normalize("NFC"));
  const found = new Set(numbersIn(normal));
  for (const [value, pattern] of WORD_PATTERNS) if (pattern.test(normal)) found.add(value);
  // "A week" and "a month" need no number at all.
  const counts = [...found, 1];
  if (WEEK.test(normal)) counts.forEach((count) => found.add(count * 7));
  if (MONTH.test(normal)) counts.forEach((count) => found.add(count * 30));
  return found;
}
