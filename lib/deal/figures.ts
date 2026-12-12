// Does a turn carry figures? (12 Dec, latency.) A turn with none (greetings, questions, "GST
// alag", "deal final") may be translated and spoken at once; a turn with any number, quantity,
// unit, price or date waits for the deal engine's full check, so no figure is ever heard before
// it is checked. When unsure, it counts as a figure (the slower, checked path).

import { latinDigits, numbersStated, readNumbers } from "./numbers";

/** Units and their spoken forms, in the six languages and romanised. */
const UNIT = /(?<![\p{L}\p{M}])(box|boxes|peti|petti|dabba|dabbe|kilo|kilos|kg|kgs|packet|packets|piece|pieces|pcs|dozen|ton|tonne|quintal|mm|বক্স|বাক্স|পেটি|কেজি|কিলো|প্যাকেট|পিস|ডজন|बॉक्स|बक्सा|डब्बा|डब्बे|डिब्बा|पेटी|पेटियां|किलो|केजी|पैकेट|पीस|दर्जन|ਬਾਕਸ|ਡੱਬਾ|ਡੱਬੇ|ਪੇਟੀ|ਕਿਲੋ|ਪੈਕੇਟ|ਦਰਜਨ|ಬಾಕ್ಸ್|ಡಬ್ಬ|ಕೆಜಿ|ಕಿಲೋ|ಪ್ಯಾಕೆಟ್|ಡಜನ್)(?![\p{L}\p{M}])/iu;

/** Days and dates said as words: today, tomorrow, the day after, weekdays. */
const DATE = /(?<![\p{L}\p{M}])(today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|aaj|kal|parso|parson|aj|কাল|আজ|আগামীকাল|পরশু|সোমবার|মঙ্গলবার|বুধবার|বৃহস্পতিবার|শুক্রবার|শনিবার|রবিবার|आज|कल|परसों|परसो|उद्या|परवा|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|रविवार|ਅੱਜ|ਕੱਲ੍ਹ|ਕੱਲ|ਪਰਸੋਂ|ਸੋਮਵਾਰ|ಇಂದು|ನಾಳೆ|ನಾಡಿದ್ದು|ಸೋಮವಾರ)(?![\p{L}\p{M}])/iu;

export function hasFigures(text: string): boolean {
  const normal = latinDigits(text.normalize("NFC"));
  if (/\d/.test(normal) || /[₹]/.test(normal)) return true;
  if (numbersStated(normal).size > 0 || readNumbers(normal).unclear) return true;
  return UNIT.test(normal) || DATE.test(normal);
}
