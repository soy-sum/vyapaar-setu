import { describe, expect, it } from "vitest";
import { parseExtraction } from "./extraction";
import { groundExtraction, inScript, translationKeepsNumbers } from "./ground";
import { hasMultiplier, latinDigits, numbersIn, numbersStated } from "./numbers";

// The translation repeats the transcript, so these tests are about the card alone.
const ground = (transcript: string, item: object, intent = "offer", terms: object = {}) =>
  groundExtraction(parseExtraction({ intent, llm_confidence: 1, items: [item], terms, translation: transcript }), transcript);
const keeps = (transcript: string, translation: string, item: object = {}, terms: object = {}) =>
  translationKeepsNumbers(parseExtraction({ intent: "offer", llm_confidence: 1, items: [item], terms, translation }), transcript);

describe("units nobody said are removed", () => {
  it("the real turn 2 failure", () => {
    const result = ground("2.5 एमएम का 1500 और 3.15 का 1450।", { size_mm: 2.5, price: 1500, price_unit: "per_box" });
    expect(result.items[0]).toMatchObject({ price: 1500, price_unit: null });
    expect(result.llm_confidence).toBe(1);
  });

  it.each([
    ["प्रति बॉक्स 1450", "per_box"], ["1450 per box", "per_box"], ["ek peti ka 1450", "per_box"], ["1450 रुपये डिब्बे का", "per_box"],
    ["3.15 এম-এর জন্য প্রতি বক্স 1450 রুপিজ দেব", "per_box"], ["প্রতি কেজি 1450", "per_kg"], ["1450 kg ka", "per_kg"],
    ["ਪ੍ਰਤੀ ਬਾਕਸ 1450", "per_box"], ["ಪ್ರತಿ ಕಿಲೋಗೆ 1450", "per_kg"], ["1450 प्रति नग", "per_piece"],
  ])("keeps a unit that was said: %s", (transcript, unit) => {
    expect(ground(transcript, { price: 1450, price_unit: unit }).items[0].price_unit).toBe(unit);
  });

  it.each(["1450 नगद", "1450 boxing", "1450 mixer"])("does not mistake %s for a unit", (transcript) => {
    expect(ground(transcript, { price: 1450, price_unit: "per_piece" }).items[0].price_unit).toBeNull();
    expect(ground(transcript, { price: 1450, price_unit: "per_box" }).items[0].price_unit).toBeNull();
  });

  it("one 'box' for a quantity does not cover the price too", () => {
    const item = { quantity: 300, quantity_unit: "box", price: 1450, price_unit: "per_box" };
    expect(ground("300 box, rate 1450", item).items[0]).toMatchObject({ quantity_unit: "box", price_unit: null });
    expect(ground("300 box, 1450 per box", item).items[0].price_unit).toBe("per_box");
    expect(ground("300 rate 1450", item).items[0]).toMatchObject({ quantity_unit: null, price_unit: null });
  });

  it("recovers a bare unit answer the model returned empty", () => {
    const empty = parseExtraction({ intent: "clarification_answer", llm_confidence: 1, items: [] });
    expect(groundExtraction(empty, "प्रति बॉक्स।").items[0]).toMatchObject({ price_unit: "per_box", price: null });
    expect(groundExtraction(empty, "बॉक्स या किलो").items).toEqual([]);
    expect(groundExtraction(empty, "ठीक है").items).toEqual([]);
  });
});

describe("numbers nobody said", () => {
  it("make the turn count as not understood", () => {
    expect(ground("3.15 का 1410 प्रति बॉक्स", { price: 1400, price_unit: "per_box" }).llm_confidence).toBe(0.4);
    expect(ground("3.15 का 1,410 प्रति बॉक्स", { price: 1410, price_unit: "per_box" }).llm_confidence).toBe(1);
    expect(ground("৩.১৫-এর ১৩৮০ প্রতি বক্স", { price: 1380, price_unit: "per_box" }).llm_confidence).toBe(1);
  });

  it("are not judged when the transcript spells numbers in words", () => {
    expect(ground("ढाई हज़ार, 3.15 वाला", { price: 2500 }).llm_confidence).toBe(1);
    expect(ground("पंद्रह सौ", { price: 1500 }).llm_confidence).toBe(1);
  });
});

it.each([["₹8,56,680", [856680]], ["1,450 और 1,500", [1450, 1500]], ["১,৪৫০", [1450]], ["2.5 mm, 300", [2.5, 300]], ["2.25 लाख", [2.25]]])(
  "reads numbers in %s", (text, numbers) => expect(numbersIn(text)).toEqual(numbers),
);

it("writes every script's digits the same way", () => {
  expect(latinDigits("৩.১৫ १४५० ੩੦ ೭")).toBe("3.15 1450 30 7");
});

it("spots the wrong script", () => {
  expect(inScript("रेट ₹1,380 per box, GST अलग", "hi-IN")).toBe(true);
  expect(inScript("3.15 ایم کے لیے پرتی باکس 1380", "hi-IN")).toBe(false);
  expect(inScript("ঠিক আছে", "hi-IN")).toBe(false);
  expect(inScript("The price is high, sir", "bn-IN")).toBe(false);
  expect(inScript("OK", "bn-IN")).toBe(true);
  expect(inScript("₹1,450", "kn-IN")).toBe(true);
});

describe("the sentence the other side hears", () => {
  const said = "3.15 का 1410, 2.5 का 1480, क्रेडिट 30 दिन।";

  it.each([
    ["3.15-এর 1410 টাকা, 2.5-এর 1480 টাকা, 30 দিন ক্রেডিট।"],
    ["2.5 mm ₹1,480, 3.15 mm ₹1,410, ক্রেডিট ৩০ দিন।"],
    ["2.5 mm ₹1,480, 3.15 mm ₹1,410, ক্রেডিট ত্রিশ দিন।"],
  ])("may be reordered or reformatted: %s", (translation) => expect(keeps(said, translation)).toBe(true));

  it.each([
    ["a changed price", "3.15-এর 1400 টাকা, 2.5-এর 1480 টাকা, 30 দিন ক্রেডিট।"],
    ["a dropped price", "3.15-এর 1410 টাকা, 2.5, 30 দিন ক্রেডিট।"],
    ["a dropped term", "3.15-এর 1410, 2.5-এর 1480।"],
    ["a changed term", "3.15-এর 1410, 2.5-এর 1480, 45 দিন ক্রেডিট।"],
    ["an added number", "3.15-এর 1410, 2.5-এর 1480, 30 দিন, GST 18% সহ।"],
  ])("is refused for %s", (_, translation) => {
    expect(keeps(said, translation)).toBe(false);
    const result = groundExtraction(parseExtraction({ intent: "offer", llm_confidence: 1, translation }), said);
    // The card knows nothing here, so there is nothing safe to say instead.
    expect(result.llm_confidence).toBe(0.4);
  });

  it("allows real lines from the live run", () => {
    expect(keeps("আমার 6013 লাগবে, 2.5 মিলিমিটার 300 বক্স আর 3.15 মিলিমিটার 200 বক্স।", "मुझे E6013 चाहिए, 2.5 mm 300 बॉक्स और 3.15 mm 200 बॉक्स।")).toBe(true);
    expect(keeps("ঠিক আছে, ভাড়া আমি দেব। 7 দিনের মধ্যে ডেলিভারি চাই।", "ठीक है, भाड़ा मैं दूँगा। सात दिन में डिलीवरी चाहिए।")).toBe(true);
    expect(keeps("हाँ, पक्का।", "হ্যাঁ, পাকা।")).toBe(true);
    expect(keeps("एक बार फिर बोलिए", "১ বার আবার বলুন")).toBe(true);
    expect(keeps("6 0 1 3 का रेट, 60 13 वाला", "E6013-এর রেট")).toBe(true);
  });

  it("compares with the card when the speaker used words", () => {
    const item = { size_mm: 3.15, price: 1410 };
    expect(keeps("चौदह सौ दस", "₹1,410", item)).toBe(true);
    expect(keeps("चौदह सौ दस", "₹1,400", item)).toBe(false);
    expect(keeps("ढाई हज़ार", "2500", { price: 2500 })).toBe(true);
    expect(keeps("ढाई हज़ार", "2500")).toBe(false);
  });
});

describe("small numbers", () => {
  it("must have been said", () => {
    expect(ground("क्रेडिट 30 दिन", {}, "offer", { credit_days: 45 }).llm_confidence).toBe(0.4);
    expect(ground("डिलीवरी 7 दिन", {}, "offer", { delivery_days: 7 }).llm_confidence).toBe(1);
    expect(ground("20 बॉक्स", { quantity: 50, quantity_unit: "box" }).llm_confidence).toBe(0.4);
    expect(ground("3.15 का 1410, सात दिन में", { price: 1410 }, "offer", { delivery_days: 7 }).llm_confidence).toBe(1);
  });

  it.each([
    ["2 हफ्ते में, 3.15 वाला", 14], ["3.15, এক সপ্তাহে", 7], ["3.15 wala, one month", 30], ["E7018, एक महीने का", 30],
  ])("understands weeks and months: %s", (transcript, days) => {
    expect(numbersStated(transcript).has(days)).toBe(true);
    expect(ground(transcript, {}, "offer", { credit_days: days }).llm_confidence).toBe(1);
  });

  it.each(["सौदा पक्का 1410", "so 1410 final", "এই দেশ 1410", "ਸੌਦਾ 1410"])("is not excused by look-alike words: %s", (transcript) => {
    expect(hasMultiplier(transcript)).toBe(false);
    expect(ground(transcript, { price: 1400 }).llm_confidence).toBe(0.4);
  });

  it.each(["चौदह सौ", "তিনশো", "पाचशे", "ਸੌ", "ಸಾವಿರ", "dhai hazaar"])("knows %s is a number in words", (text) => expect(hasMultiplier(text)).toBe(true));
});
