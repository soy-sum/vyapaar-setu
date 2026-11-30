export type Grade = "E6013" | "E7018";

export const GST_RATE = 0.18;
const BOX_KG = 20;

export interface CatalogueItem {
  id: string;
  grade: Grade;
  sizeMm: number;
  boxKg: number;
  /** List prices in INR. Per-kg is a separate list price, not box price / box weight. */
  pricePerBox: number;
  pricePerKg: number;
  /** Seller-only. Never show or speak this to the buyer. */
  floorPerBox: number;
  /** Assumed to be the box floor spread over the box weight. */
  floorPerKg: number;
  aliases: string[];
}

const GRADE_ALIASES: Record<Grade, string[]> = {
  E6013: [
    "E6013", "6013", "E 6013", "sixty thirteen", "six zero one three",
    "saath sau terah", "saath terah", "साठ सौ तेरह", "साठ तेरह",
    "shat tero", "ষাট তেরো", "ছয় শূন্য এক তিন",
  ],
  E7018: [
    "E7018", "7018", "E 7018", "seventy eighteen", "seven zero one eight", "low hydrogen",
    "sattar sau atharah", "sattar atharah", "सत्तर सौ अठारह", "सत्तर अठारह",
    "sottor atharo", "সত্তর আঠারো", "সাত শূন্য এক আট",
  ],
};

const SIZE_ALIASES: Record<string, string[]> = {
  "2.5": [
    "2.5", "2.5 mm", "two point five", "dhai", "dhai mm", "do point paanch",
    "ढाई", "दो पॉइंट पाँच",
    "arai", "আড়াই", "দুই পয়েন্ট পাঁচ",
  ],
  "3.15": [
    "3.15", "3.15 mm", "three point one five", "teen point ek paanch",
    "teen point pandrah", "तीन पॉइंट एक पाँच", "तीन पॉइंट पंद्रह",
    "tin point ek panch", "তিন পয়েন্ট এক পাঁচ", "তিন পয়েন্ট পনেরো",
  ],
};

function item(
  grade: Grade,
  sizeMm: number,
  pricePerBox: number,
  pricePerKg: number,
  floorPerBox: number,
): CatalogueItem {
  return {
    id: `${grade}-${sizeMm}`,
    grade,
    sizeMm,
    boxKg: BOX_KG,
    pricePerBox,
    pricePerKg,
    floorPerBox,
    floorPerKg: floorPerBox / BOX_KG,
    aliases: [...GRADE_ALIASES[grade], ...SIZE_ALIASES[String(sizeMm)]],
  };
}

export const CATALOGUE: CatalogueItem[] = [
  item("E6013", 2.5, 1500, 78, 1420),
  item("E6013", 3.15, 1450, 75, 1400),
  item("E7018", 3.15, 2400, 125, 2280),
];

function includesAlias(text: string, aliases: string[]): boolean {
  return aliases.some((alias) => {
    // NFC on both sides: Indic letters such as ড় have two spellings.
    const escaped = alias.normalize("NFC").toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Word edges that also work for Indic scripts, where \b does not.
    return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escaped}(?![\\p{L}\\p{M}\\p{N}])`, "u").test(text);
  });
}

/** Product codes and sizes named in words ("saath sau terah", "dhai", "আড়াই"), as numbers. */
export function catalogueNumbersIn(spoken: string): number[] {
  const text = spoken.normalize("NFC").toLowerCase().replace(/(\d)(?=\p{L})/gu, "$1 ");
  return [
    ...(Object.keys(GRADE_ALIASES) as Grade[]).filter((grade) => includesAlias(text, GRADE_ALIASES[grade])).map((grade) => Number(grade.slice(1))),
    ...Object.keys(SIZE_ALIASES).filter((size) => includesAlias(text, SIZE_ALIASES[size])).map(Number),
  ];
}

/** Returns every item that fits what was said. More than one result means "ask which". */
export function findCatalogueItems(spoken: string): CatalogueItem[] {
  // "3.15mm" -> "3.15 mm", so units stuck to a number still match.
  const text = spoken.normalize("NFC").toLowerCase().replace(/(\d)(?=\p{L})/gu, "$1 ");
  const grades = (Object.keys(GRADE_ALIASES) as Grade[]).filter((g) => includesAlias(text, GRADE_ALIASES[g]));
  const sizes = Object.keys(SIZE_ALIASES).filter((s) => includesAlias(text, SIZE_ALIASES[s]));
  if (grades.length === 0 && sizes.length === 0) return [];
  return CATALOGUE.filter(
    (entry) =>
      (grades.length === 0 || grades.includes(entry.grade)) &&
      (sizes.length === 0 || sizes.includes(String(entry.sizeMm))),
  );
}
