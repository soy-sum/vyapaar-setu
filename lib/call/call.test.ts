import { expect, it } from "vitest";
import { percentile } from "./latency";
import { splitForSpeech } from "./live-voice";
import { keepsKeys, TALK_KEYS } from "./useTalkKeys";

it.each([
  ["ठीक है। भाड़ा मैं दूँगा। सात दिन में।", ["ठीक है।", "भाड़ा मैं दूँगा। सात दिन में।"]],
  ["2.5 mm প্রতি বক্স ₹1,500, 3.15 mm প্রতি বক্স ₹1,450।", ["2.5 mm প্রতি বক্স ₹1,500,", "3.15 mm প্রতি বক্স ₹1,450।"]],
  ["3.15 mm ₹1,410. Credit 30 days.", ["3.15 mm ₹1,410.", "Credit 30 days."]],
  ["पक्का?", ["पक्का?"]],
  ["नमस्कार, मुझे 6013 चाहिए, 300 बॉक्स।", ["नमस्कार, मुझे 6013 चाहिए,", "300 बॉक्स।"]],
  ["no punctuation", ["no punctuation"]],
])("splits %s without losing words", (text, parts) => {
  expect(splitForSpeech(text)).toEqual(parts);
  expect(parts.join(" ")).toBe(text);
});

it("finds nearest-rank percentiles", () => {
  expect(percentile([], 50)).toBeNull();
  expect(percentile([5, 1, 3], 50)).toBe(3);
  expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
});

it("leaves Space and Enter alone where they already do something", () => {
  const on = (tag: string) => ({ closest: (selector: string) => (selector.split(", ").includes(tag) ? {} : null) }) as unknown as EventTarget;
  expect([keepsKeys(on("button")), keepsKeys(on("select")), keepsKeys(on("main")), keepsKeys(null)]).toEqual([true, true, false, false]);
  expect([TALK_KEYS.seller.code, TALK_KEYS.buyer.code]).toEqual(["Space", "Enter"]);
});

it("Enter is the buyer's even when the seller's talk button has the focus", () => {
  // A talk button is also a button.
  const talk = { closest: () => ({}) } as unknown as EventTarget;
  expect(keepsKeys(talk)).toBe(false);
});
