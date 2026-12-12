import { describe, expect, it } from "vitest";
import { hasFigures } from "./figures";

describe("does a turn carry figures?", () => {
  it("numbers in digits or words, units and dates are figures", () => {
    for (const text of [
      "पचास बॉक्स", "1480 per box", "চোদ্দশো টাকা", "ढाई का रेट", "तीस दिन का क्रेडिट", "एक हफ्ते में", "सवा लाख", "6013",
      "per box", "किलो के हिसाब से", "বাক্স প্রতি", "kal tak bhej do", "আগামীকাল দিতে পারবেন?", "₹ kitna?", "hazaar", "ek do din",
    ]) expect(hasFigures(text), text).toBe(true);
  });

  it("greetings, questions and terms without figures are not", () => {
    for (const text of [
      "नमस्ते, कैसे हैं आप?", "নমস্কার, ভালো আছেন?", "GST अलग", "ठीक है, डील फाइनल", "rate kya hai?", "फ्रेट आप देंगे",
      "এডভান্স পেমেন্ট করব", "Kolkata delivery chahiye", "ಸರಿ, ಮುಂದುವರಿಸಿ", "আমি একটু ভেবে দেখি",
    ]) expect(hasFigures(text), text).toBe(false);
  });
});
