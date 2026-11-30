import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findCatalogueItems } from "@/lib/catalogue";
import { renderPacking, renderSum } from "@/lib/deal/lines";
import { LANGUAGES, type LanguageCode } from "@/lib/languages";
import { LABELS } from "./labels";
import { fill, NEEDS_NATIVE_REVIEW, SETU_LINES, type SetuLines } from "./setu-lines";

const CODES: LanguageCode[] = ["en-IN", "hi-IN", "bn-IN", "pa-IN", "mr-IN", "kn-IN"];

const SCRIPTS: Record<LanguageCode, RegExp> = {
  "en-IN": /[A-Za-z]/,
  "hi-IN": /\p{Script=Devanagari}/u,
  "bn-IN": /\p{Script=Bengali}/u,
  "pa-IN": /\p{Script=Gurmukhi}/u,
  "mr-IN": /\p{Script=Devanagari}/u,
  "kn-IN": /\p{Script=Kannada}/u,
};

/** {"units.box": "box", ...} */
function flatten(value: object, prefix = ""): Record<string, string> {
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, entry]) =>
      typeof entry === "string" ? [[prefix + key, entry]] : Object.entries(flatten(entry as object, `${prefix}${key}.`)),
    ),
  );
}

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

it("supports exactly the six languages", () => {
  expect(LANGUAGES.map((language) => language.code).sort()).toEqual([...CODES].sort());
  expect(Object.keys(SETU_LINES).sort()).toEqual([...CODES].sort());
  expect(Object.keys(LABELS).sort()).toEqual([...CODES].sort());
  expect(NEEDS_NATIVE_REVIEW).toEqual(["pa-IN", "mr-IN", "kn-IN"]);
});

describe.each([
  ["Setu lines", SETU_LINES],
  ["labels", LABELS],
] as const)("%s", (_, table) => {
  const english = flatten(table["en-IN"]);

  it.each(CODES)("%s has every line and placeholder, in its own script", (code) => {
    const lines = flatten(table[code]);
    expect(Object.keys(lines).sort()).toEqual(Object.keys(english).sort());
    for (const [key, text] of Object.entries(lines)) {
      expect(text.trim(), key).not.toBe("");
      expect(placeholders(text), key).toEqual(placeholders(english[key]));

      const words = text.replace(/\{\w+\}/g, "").replace(/GST|AI|18%/g, "");
      const other = [...words].filter((char) => /\p{L}/u.test(char) && !SCRIPTS[code].test(char));
      expect(other, `${key} mixes scripts`).toEqual([]);
      // Templates that are only placeholders have no words to check.
      if (/\p{L}/u.test(words)) expect(words, key).toMatch(SCRIPTS[code]);
      // An untranslated copy of the English line.
      if (code !== "en-IN" && /\p{L}/u.test(words)) expect(text, key).not.toBe(english[key]);
    }
  });
});

it("Marathi is not a copy of Hindi", () => {
  const hi = flatten(SETU_LINES["hi-IN"]);
  const sentences = Object.entries(flatten(SETU_LINES["mr-IN"])).filter(([key, text]) => text.includes(" ") && !key.includes(".") && /\p{L}{3}/u.test(text.replace(/\{\w+\}/g, "")));
  expect(sentences.filter(([key, text]) => text === hi[key]).map(([key]) => key)).toEqual([]);
});

it("refuses to speak a line with a missing value", () => {
  expect(() => fill("{old} {new}", { old: "x" })).toThrow("{new}");
});

describe("docs/SPEC.md section 7", () => {
  const spec = readFileSync("docs/SPEC.md", "utf8");
  const rows = new Map(
    spec
      .slice(spec.indexOf("## 7."), spec.indexOf("## 8."))
      .split("\n")
      .filter((row) => row.startsWith("| "))
      .map((row) => row.split("|").slice(1, 4).map((cell) => cell.trim()) as [string, string, string])
      .map(([purpose, hi, bn]) => [purpose, { hi, bn }]),
  );
  const KEYS: [string, keyof SetuLines][] = [
    ["Greeting + disclosure", "greeting"], ["Didn't catch", "didntCatch"], ["Move closer (2nd fail)", "moveCloser"],
    ["Unit ambiguity", "unitAmbiguity"], ["Missing field", "missingField"], ["Conflict", "conflict"],
    ["Read-back ending", "readBackEnding"], ["Confirmed", "confirmed"], ["Turn limit", "turnLimit"],
  ];

  it("has no rows we do not check", () => {
    expect([...rows.keys()].filter((key) => key !== "Purpose").sort()).toEqual(KEYS.map(([purpose]) => purpose).sort());
  });

  it.each(KEYS)("%s matches exactly in Hindi and Bengali", (purpose, key) => {
    expect(SETU_LINES["hi-IN"][key]).toBe(rows.get(purpose)!.hi);
    expect(SETU_LINES["bn-IN"][key]).toBe(rows.get(purpose)!.bn);
  });
});

it.each([
  ["আড়াই mm 6013", ["E6013-2.5"]],
  ["ষাট তেরো তিন পয়েন্ট এক পাঁচ", ["E6013-3.15"]],
  ["সত্তর আঠারো", ["E7018-3.15"]],
  ["साठ सौ तेरह ढाई", ["E6013-2.5"]],
])("recognises %s", (spoken, ids) => {
  expect(findCatalogueItems(spoken).map((item) => item.id)).toEqual(ids);
  // Same words typed with decomposed letters.
  expect(findCatalogueItems(spoken.normalize("NFD")).map((item) => item.id)).toEqual(ids);
});

describe("pricing basis", () => {
  it.each(CODES)("%s shows the box weight and a sum that can be checked", (code) => {
    const { units } = SETU_LINES[code];
    const packing = renderPacking({ amount: 300, unit: "box" }, 20, code)!;
    expect(packing).toBe(`1 ${units.box} = 20 ${units.kg} · 300 ${units.box} = 6,000 ${units.kg}`);
    const sum = renderSum({ amount: 300, unit: "box" }, { amount: 78, unit: "per_kg" }, 20, code);
    expect(sum).toContain(`300 ${units.box} × 20 ${units.kg} × `);
    expect(sum).toContain("₹78");
  });

  it("reads the other way round, and says nothing when it cannot know", () => {
    expect(renderPacking({ amount: 6000, unit: "kg" }, 20, "en-IN")).toBe("1 box = 20 kg · 6,000 kg = 300 box");
    expect(renderPacking({ amount: 50, unit: "kg" }, 20, "en-IN")).toBe("1 box = 20 kg · 50 kg = 2.50 box");
    expect(renderSum({ amount: 6000, unit: "kg" }, { amount: 1480, unit: "per_box" }, 20, "en-IN")).toBe("6,000 kg ÷ 20 kg × ₹1,480 per box");
    expect(renderSum({ amount: 300, unit: "box" }, { amount: 1480, unit: "per_box" }, 20, "en-IN")).toBe("300 box × ₹1,480 per box");
    expect(renderPacking({ amount: 5, unit: "packet" }, 20, "en-IN")).toBeNull();
    expect(renderPacking({ amount: 5, unit: "box" }, null, "en-IN")).toBeNull();
  });
});
