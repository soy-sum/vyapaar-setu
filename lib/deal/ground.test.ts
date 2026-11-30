import { describe, expect, it } from "vitest";
import { parseExtraction } from "./extraction";
import { groundExtraction, inScript, latinDigits, numbersIn } from "./ground";

const ground = (transcript: string, item: object, intent = "offer") =>
  groundExtraction(parseExtraction({ intent, llm_confidence: 1, items: [item] }), transcript);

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
