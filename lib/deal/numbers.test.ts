import { describe, expect, it } from "vitest";
import { checkedNumbers } from "@/lib/call/number-check";
import { parseExtraction } from "./extraction";
import { groundExtraction } from "./ground";
import { BENGALI_WORDS, HINDI_WORDS } from "./number-words";
import { readable, readNumbers } from "./numbers";

describe("number words", () => {
  it.each([["Hindi", HINDI_WORDS], ["Bengali", BENGALI_WORDS]])("%s has every number from 1 to 99, all different", (_, words) => {
    expect(words).toHaveLength(99);
    expect(new Set(words).size).toBe(99);
    words.forEach((word, index) => expect(readNumbers(`x ${word} y`).numbers, word).toEqual([index + 1]));
  });

  it.each([
    ["चौदह सौ दस", [1410]], ["पंद्रह सौ", [1500]], ["ढाई हज़ार", [2500]], ["सवा लाख", [125000]], ["सवा दो लाख", [225000]],
    ["साढ़े तीन सौ", [350]], ["पौने दो सौ", [175]], ["एक हज़ार चार सौ पचास", [1450]], ["दो सौ बॉक्स", [200]], ["सौ बॉक्स", [100]],
    ["চোদ্দশো পঞ্চাশ", [1450]], ["তেরোশো আশি", [1380]], ["পনেরোশো", [1500]], ["এক হাজার চারশো", [1400]], ["তিনশো বক্স", [300]],
    ["1.5 लाख", [150000]], ["2 lakh 50 thousand", [250000]], ["twenty five days", [25]], ["fourteen hundred fifty", [1450]],
    ["2.5 एमएम का पंद्रह सौ और 3.15 का चौदह सौ पचास।", [2.5, 1500, 3.15, 1450]],
    ["3.15 का चौदह सौ दस, 2.5 का चौदह सौ अस्सी। क्रेडिट तीस दिन।", [3.15, 1410, 2.5, 1480, 30]],
    ["সাত আট দিন", [7, 8]], ["1,410", [1410]],
  ])("reads %s", (text, numbers) => {
    expect(readNumbers(text).numbers).toEqual(numbers);
    expect(readable(text)).toBe(true);
  });

  it.each(["chaudah sau pachaas", "ਚੌਦਾਂ ਸੌ", "ನೂರು"])("says when %s may not have been read", (text) => expect(readable(text)).toBe(false));
});

const hear = (transcript: string, item: object, translation: string, terms: object = {}) => {
  const extraction = groundExtraction(parseExtraction({ intent: "offer", llm_confidence: 0.95, items: [item], terms, translation }), transcript);
  return { extraction, tick: checkedNumbers(extraction, transcript, translation, "bn-IN") };
};

describe("the independent review's probes", () => {
  it.each([
    ["चौदह सौ दस", { price: 1510 }, "₹1,510"],
    ["3.15 का rate 1410 per box, दो सौ बॉक्स", { size_mm: 3.15, price: 1510, price_unit: "per_box", quantity: 200, quantity_unit: "box" }, "3.15 mm 1510, 200"],
    ["1410 per box, कुल एक लाख का माल", { price: 1310, price_unit: "per_box" }, "1310, 100000"],
  ])("C2: a wrong price is not accepted: %s", (transcript, item, translation) => {
    const { extraction, tick } = hear(transcript, item, translation);
    expect(extraction.llm_confidence).toBe(0.4);
    expect(tick).toBeUndefined();
  });

  it("C2: no tick when the numbers could not be read", () => {
    const { tick } = hear("chaudah sau dus", { price: 1410 }, "₹1,410");
    expect(tick).toBeUndefined();
  });

  it.each([
    ["3.15 का 1410, क्रेडिट पैंतीस दिन", { size_mm: 3.15, price: 1410 }, "3.15 1410, 35 দিন", { credit_days: 35 }],
    ["2.5 mm के अस्सी बॉक्स", { size_mm: 2.5, quantity: 80, quantity_unit: "box" }, "2.5 mm 80 বক্স", {}],
    ["3.15, इक्कीस दिन", { size_mm: 3.15 }, "3.15, 21 দিন", { credit_days: 21 }],
    ["3.15 mm, একুশ দিন", { size_mm: 3.15 }, "3.15, 21", { credit_days: 21 }],
  ])("C3: ordinary number words are understood: %s", (transcript, item, translation, terms) => {
    const { extraction, tick } = hear(transcript, item, translation, terms);
    expect(extraction.llm_confidence).toBe(0.95);
    expect(extraction.numbers).toBe("checked");
    expect(tick).toBeDefined();
  });

  it.each([
    "2.5 mm 300 box चाहिए, 3.15 का 1450", "2.5 के 300 बॉक्स, 3.15 का रेट 1450", "300 box 2.5, 3.15 ka rate 1450, GST 18 per cent",
  ])("C5: the quantity's unit does not reach another price: %s", (transcript) => {
    const extraction = groundExtraction(
      parseExtraction({
        intent: "offer", llm_confidence: 1, translation: transcript,
        items: [{ size_mm: 2.5, quantity: 300, quantity_unit: "box" }, { size_mm: 3.15, price: 1450, price_unit: "per_box" }],
      }),
      transcript,
    );
    expect(extraction.items[0].quantity_unit).toBe("box");
    expect(extraction.items[1].price_unit).toBeNull();
  });

  it.each([
    "2.5 mm 300 box चाहिए, 3.15 का 1450 प्रति बॉक्स", "2.5 के 300 बॉक्स, 3.15 का 1450 per box", "300 box 2.5, एक box का 1450, 3.15 वाला",
  ])("C5: a unit that was said is kept: %s", (transcript) => {
    const extraction = groundExtraction(
      parseExtraction({
        intent: "offer", llm_confidence: 1, translation: transcript,
        items: [{ size_mm: 2.5, quantity: 300, quantity_unit: "box" }, { size_mm: 3.15, price: 1450, price_unit: "per_box" }],
      }),
      transcript,
    );
    expect(extraction.items[1].price_unit).toBe("per_box");
  });
});
