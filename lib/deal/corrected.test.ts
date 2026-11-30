import { describe, expect, it } from "vitest";
import type { LanguageCode } from "@/lib/languages";
import { createDeal, processTurn } from "./engine";
import { parseExtraction } from "./extraction";
import { groundExtraction } from "./ground";
import { renderAction } from "./lines";
import type { Action, DealState, Party } from "./types";

/** One turn as it really runs: interpreter reply, ground check, then the engine. */
function hear(
  transcript: string,
  translation: string,
  understood: { items?: object[]; terms?: object; intent?: string } = {},
  state: DealState = createDeal(),
  party: Party = "seller",
) {
  const reply = parseExtraction({ intent: "counter_offer", llm_confidence: 0.95, ...understood, translation });
  const extraction = parseExtraction(JSON.parse(JSON.stringify(groundExtraction(reply, transcript))));
  return processTurn(state, { id: "t", party, at: 0, extraction });
}
const spoken = (state: DealState, actions: Action[], language: LanguageCode) =>
  actions.filter((action) => !("silent" in action)).map((action) => renderAction(state, action, language)).join(" ");

const ITEM = { product_code: "E6013", size_mm: 3.15, price: 1410, price_unit: "per_box" };
const SAID = "E6013 3.15 का 1410 प्रति बॉक्स, क्रेडिट 30 दिन।";
const CARD = { items: [ITEM], terms: { credit_days: 30 } };

describe("a translation with wrong numbers is never spoken", () => {
  it.each([
    ["changes 1,410 to 1,400", "E6013 3.15 প্রতি বক্স 1,400, ক্রেডিট 30 দিন।"],
    ["drops 30 days", "E6013 3.15 প্রতি বক্স 1,410।"],
    ["changes 30 days to 45", "E6013 3.15 প্রতি বক্স 1,410, ক্রেডিট 45 দিন।"],
    ["changes the size", "E6013 2.5 প্রতি বক্স 1,410, ক্রেডিট 30 দিন।"],
    ["changes the product", "E7018 3.15 প্রতি বক্স 1,410, ক্রেডিট 30 দিন।"],
    ["adds a number", "E6013 3.15 প্রতি বক্স 1,410, ক্রেডিট 30 দিন, GST 18%।"],
  ])("when it %s", (_, translation) => {
    const { state, actions } = hear(SAID, translation, CARD);
    expect(actions.map((action) => action.type)).toEqual(["deliver_corrected"]);
    expect(actions[0]).toMatchObject({ to: "buyer", original: translation });
    expect(spoken(state, actions, "bn-IN")).toBe("E6013 3.15 mm প্রতি বক্স ₹1,410, ক্রেডিট 30 দিন।");
    expect(spoken(state, actions, "en-IN")).toBe("E6013 3.15 mm at ₹1,410 per box, credit 30 days.");
  });

  it("is spoken as it is when the numbers are right", () => {
    const { actions } = hear(SAID, "E6013 3.15 প্রতি বক্স ₹1,410, ক্রেডিট ৩০ দিন।", CARD);
    expect(actions).toEqual([{ type: "deliver", to: "buyer", translation: "E6013 3.15 প্রতি বক্স ₹1,410, ক্রেডিট 30 দিন।" }]);
  });
});

// Right and wrong sentences written with each script's own digits.
const NATIVE: [LanguageCode, string, string][] = [
  ["en-IN", "E6013 3.15 at 1,410 per box, credit 30 days", "E6013 3.15 at 1,400 per box, credit 30 days"],
  ["hi-IN", "E६०१३ ३.१५ का १,४१० प्रति बॉक्स, क्रेडिट ३० दिन", "E६०१३ ३.१५ का १,४०० प्रति बॉक्स, क्रेडिट ३० दिन"],
  ["bn-IN", "E৬০১৩ ৩.১৫ প্রতি বক্স ১,৪১০, ক্রেডিট ৩০ দিন", "E৬০১৩ ৩.১৫ প্রতি বক্স ১,৪০০, ক্রেডিট ৩০ দিন"],
  ["pa-IN", "E੬੦੧੩ ੩.੧੫ ਦਾ ੧,੪੧੦ ਪ੍ਰਤੀ ਬਾਕਸ, ਕ੍ਰੈਡਿਟ ੩੦ ਦਿਨ", "E੬੦੧੩ ੩.੧੫ ਦਾ ੧,੪੦੦ ਪ੍ਰਤੀ ਬਾਕਸ, ਕ੍ਰੈਡਿਟ ੩੦ ਦਿਨ"],
  ["mr-IN", "E६०१३ ३.१५ चा १,४१० प्रति बॉक्स, क्रेडिट ३० दिवस", "E६०१३ ३.१५ चा १,४०० प्रति बॉक्स, क्रेडिट ३० दिवस"],
  ["kn-IN", "E೬೦೧೩ ೩.೧೫ ಗೆ ೧,೪೧೦ ಪ್ರತಿ ಬಾಕ್ಸ್‌ಗೆ, ಕ್ರೆಡಿಟ್ ೩೦ ದಿನ", "E೬೦೧೩ ೩.೧೫ ಗೆ ೧,೪೦೦ ಪ್ರತಿ ಬಾಕ್ಸ್‌ಗೆ, ಕ್ರೆಡಿಟ್ ೩೦ ದಿನ"],
];

describe.each(NATIVE)("%s digits", (language, right, wrong) => {
  it("are read in the transcript and in the translation", () => {
    for (const [, other] of NATIVE) {
      expect(hear(other, right, CARD).actions.map((action) => action.type)).toEqual(["deliver"]);
    }
  });

  it("are caught when wrong, and the right value is spoken", () => {
    const { state, actions } = hear(SAID, wrong, CARD);
    expect(actions.map((action) => action.type)).toEqual(["deliver_corrected"]);
    const text = spoken(state, actions, language);
    expect(text).toContain("₹1,410");
    expect(text).toContain("30");
    expect(text).not.toContain("1,400");
  });
});

describe("when the card cannot replace the sentence", () => {
  it("asks the speaker to repeat and changes nothing", () => {
    const before = createDeal();
    // 1350 was said but is not a deal value, so the card would leave it out.
    const result = hear("3.15 का 1410 प्रति बॉक्स, दूसरे 1350 देते हैं।", "3.15 প্রতি বক্স 1410, অন্যরা 1300 দেয়।", { items: [ITEM] }, before);
    expect(result.actions).toEqual([{ type: "didnt_catch", to: "seller", repeated: false }]);
    expect(result.state.lines).toEqual([]);
  });

  it("asks again when the card's own number was never said", () => {
    expect(hear(SAID, "x 3.15 1410 30 6013", { items: [{ ...ITEM, price: 1400 }] }).actions[0].type).toBe("didnt_catch");
  });

  it("asks again for a wrong number with no deal content", () => {
    expect(hear("आज 5 लोग आए थे", "আজ 7 জন এসেছিল", { intent: "smalltalk" }).actions[0].type).toBe("didnt_catch");
  });

  it("never speaks a card value that is still unclear", () => {
    const { actions } = hear("3.15 E6013 का 1410", "3.15 E6013 1400", { items: [{ ...ITEM, price_unit: null }] });
    expect(actions.map((action) => action.type)).toEqual(["ask_price_unit"]);
  });
});

describe("products and sizes nobody said", () => {
  it("are not taken from the model", () => {
    const { items } = groundExtraction(
      parseExtraction({ intent: "offer", llm_confidence: 1, translation: "2.5 1500", items: [{ product_code: "E7018", size_mm: 3.15, price: 1500 }] }),
      "2.5 का 1500",
    );
    expect(items[0]).toMatchObject({ product_code: null, size_mm: null, price: 1500 });
  });

  it("may be said in words", () => {
    const { items } = groundExtraction(
      parseExtraction({ intent: "offer", llm_confidence: 1, translation: "E6013 2.5 1500", items: [{ product_code: "E6013", size_mm: 2.5, price: 1500 }] }),
      "साठ सौ तेरह ढाई का 1500",
    );
    expect(items[0]).toMatchObject({ product_code: "E6013", size_mm: 2.5 });
  });
});
