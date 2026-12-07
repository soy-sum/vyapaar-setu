// Short answers understood without the LLM: yes/no, keypad digits, and language names.
// Plain word lists, so the opening and the read-back are fast and predictable.

import type { LanguageCode } from "@/lib/languages";

const YES = ["हाँ", "हां", "हा", "हाँजी", "जी", "ठीक", "सही", "पक्का", "पक्की", "होय", "हो", "हय", "बरोबर", "हैं", "है", "बिल्कुल", "चलेगा", "হ্যাঁ", "হাঁ", "হ্যা", "ঠিক", "আছে", "পাকা", "ঠিকই", "একদম", "রাজি", "ਹਾਂ", "ਹਾਂਜੀ", "ਜੀ", "ਠੀਕ", "ਪੱਕਾ", "ಹೌದು", "ಸರಿ", "ಓಕೆ", "yes", "yeah", "yep", "haan", "han", "ha", "ji", "hyan", "hyaan", "hya", "haanji", "hanji", "hoy", "houdu", "sari", "ok", "okay", "okey", "sure", "correct", "right", "done", "pakka", "theek", "thik", "hai", "confirm", "confirmed", "agree", "agreed"];
const NO = ["नहीं", "नही", "ना", "न", "नाही", "नको", "না", "নাহ", "নয়", "ਨਹੀਂ", "ਨਾ", "ಇಲ್ಲ", "ಬೇಡ", "no", "nahi", "nahin", "nope", "na", "naa", "nako", "illa"];
const YES_SET = new Set(YES);
const NO_SET = new Set(NO);

const words = (text: string) => text.toLowerCase().normalize("NFC").split(/[\s,.!?।॥'"\-:;]+/u).filter(Boolean);

/** "yes" or "no" for a short answer made only of such words; null for anything else. */
export function yesNo(text: string): "yes" | "no" | null {
  const list = words(text);
  if (list.length === 0 || list.length > 4) return null;
  const yes = list.some((w) => YES_SET.has(w));
  const no = list.some((w) => NO_SET.has(w));
  if (yes === no) return null;
  // Every word must be part of the answer, so "हाँ, 45 दिन" still goes to the interpreter.
  return list.every((w) => YES_SET.has(w) || NO_SET.has(w)) ? (yes ? "yes" : "no") : null;
}

export const digitAnswer = (digit: string | undefined) => (digit === "1" ? "yes" : digit === "2" ? "no" : null);

/** Each language's name as people say it, in the scripts they may be transcribed in. */
const LANGUAGE_WORDS: Record<LanguageCode, string[]> = {
  "bn-IN": ["বাংলা", "বাংলায়", "বাঙালি", "bangla", "banglay", "banglai", "bengali", "bangali", "बांग्ला", "बंगाली", "बंगला", "ਬੰਗਾਲੀ", "ಬಂಗಾಳಿ"],
  "hi-IN": ["হিন্দি", "হিন্দিতে", "हिंदी", "हिन्दी", "hindi", "hindite", "hindime", "ਹਿੰਦੀ", "ಹಿಂದಿ"],
  "en-IN": ["english", "inglish", "angrezi", "ইংরেজি", "ইংরেজিতে", "ইংলিশ", "इंग्लिश", "अंग्रेज़ी", "अंग्रेजी", "इंग्रजी", "ਅੰਗਰੇਜ਼ੀ", "ਇੰਗਲਿਸ਼", "ಇಂಗ್ಲಿಷ್"],
  "mr-IN": ["marathi", "मराठी", "मराठीत", "মারাঠি", "ਮਰਾਠੀ", "ಮರಾಠಿ"],
  "pa-IN": ["punjabi", "panjabi", "पंजाबी", "ਪੰਜਾਬੀ", "পাঞ্জাবি", "ಪಂಜಾಬಿ"],
  "kn-IN": ["kannada", "कन्नड़", "कन्नड", "ಕನ್ನಡ", "ಕನ್ನಡದಲ್ಲಿ", "কন্নড়", "ਕੰਨੜ"],
};

/** The one language named in the answer, or null if none or more than one. */
export function namedLanguage(text: string): LanguageCode | null {
  const list = words(text);
  const found = (Object.keys(LANGUAGE_WORDS) as LanguageCode[]).filter((code) =>
    LANGUAGE_WORDS[code].some((name) => list.some((w) => w === name.toLowerCase() || w.startsWith(name.toLowerCase()))),
  );
  return found.length === 1 ? found[0] : null;
}

/** Keypad choices for the language question: the saved language first, then Hindi, English, Bengali. */
export function languageChoices(saved: LanguageCode): LanguageCode[] {
  return [saved, ...(["hi-IN", "en-IN", "bn-IN"] as LanguageCode[]).filter((code) => code !== saved)].slice(0, 3);
}

export type LanguageAnswer = { language: LanguageCode } | { no: true } | null;

/** The buyer's answer to "shall we speak in X?". */
export function chooseLanguage(text: string, digit: string | undefined, current: LanguageCode, choices: LanguageCode[]): LanguageAnswer {
  if (digit) {
    const picked = choices[Number(digit) - 1];
    return picked ? { language: picked } : null;
  }
  const named = namedLanguage(text);
  if (named) return { language: named };
  const answer = yesNo(text);
  if (answer === "yes") return { language: current };
  if (answer === "no") return { no: true };
  return null;
}
