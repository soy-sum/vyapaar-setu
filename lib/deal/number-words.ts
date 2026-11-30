// Number words, 1 to 99 in order, for the demo languages. Others have the common ones only.

const list = (words: string) => words.trim().split(/\s+/);

const HINDI = list(`
एक दो तीन चार पाँच छह सात आठ नौ दस
ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस
इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस
इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस
इकतालीस बयालीस तैंतालीस चौवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास
इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ
इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर
इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी
इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे
इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे`);

const BENGALI = list(`
এক দুই তিন চার পাঁচ ছয় সাত আট নয় দশ
এগারো বারো তেরো চৌদ্দ পনেরো ষোলো সতেরো আঠারো উনিশ বিশ
একুশ বাইশ তেইশ চব্বিশ পঁচিশ ছাব্বিশ সাতাশ আটাশ ঊনত্রিশ ত্রিশ
একত্রিশ বত্রিশ তেত্রিশ চৌত্রিশ পঁয়ত্রিশ ছত্রিশ সাঁইত্রিশ আটত্রিশ ঊনচল্লিশ চল্লিশ
একচল্লিশ বিয়াল্লিশ তেতাল্লিশ চুয়াল্লিশ পঁয়তাল্লিশ ছেচল্লিশ সাতচল্লিশ আটচল্লিশ ঊনপঞ্চাশ পঞ্চাশ
একান্ন বাহান্ন তিপ্পান্ন চুয়ান্ন পঞ্চান্ন ছাপ্পান্ন সাতান্ন আটান্ন ঊনষাট ষাট
একষট্টি বাষট্টি তেষট্টি চৌষট্টি পঁয়ষট্টি ছেষট্টি সাতষট্টি আটষট্টি ঊনসত্তর সত্তর
একাত্তর বাহাত্তর তিয়াত্তর চুয়াত্তর পঁচাত্তর ছিয়াত্তর সাতাত্তর আটাত্তর ঊনআশি আশি
একাশি বিরাশি তিরাশি চুরাশি পঁচাশি ছিয়াশি সাতাশি আটাশি ঊননব্বই নব্বই
একানব্বই বিরানব্বই তিরানব্বই চুরানব্বই পঁচানব্বই ছিয়ানব্বই সাতানব্বই আটানব্বই নিরানব্বই`);

const ENGLISH = list(`
one two three four five six seven eight nine ten
eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen`);
const ENGLISH_TENS = list("twenty thirty forty fifty sixty seventy eighty ninety");

/** Other spellings, and the common numbers in the languages without a full list. */
const OTHERS: [number, string][] = [
  [1, "ek ਇੱਕ ಒಂದು"], [2, "दोन দু ਦੋ ಎರಡು"], [3, "teen ਤਿੰਨ ಮೂರು"], [4, "chaar ਚਾਰ ನಾಲ್ಕು"],
  [5, "paanch पांच पाच ਪੰਜ ಐದು"], [6, "chhah छः छे छ सहा ਛੇ ಆರು"], [7, "saat ਸੱਤ ಏಳು"], [8, "aath ਅੱਠ ಎಂಟು"],
  [9, "nau नऊ ਨੌਂ ಒಂಬತ್ತು"], [10, "das दहा ਦਸ ಹತ್ತು"], [11, "gyarah अकरा ਗਿਆਰਾਂ ಹನ್ನೊಂದು"], [12, "baarah बारा ਬਾਰਾਂ ಹನ್ನೆರಡು"],
  [13, "terah तेरा ਤੇਰਾਂ"], [14, "chaudah चौदा চোদ্দ ਚੌਦਾਂ"], [15, "pandrah पन्द्रह पंधरा পনের ਪੰਦਰਾਂ ಹದಿನೈದು"], [16, "solah सोळा ষোল ਸੋਲਾਂ"],
  [18, "अट्ठारह आठरा অষ্টাদশ"], [20, "bees वीस কুড়ি ਵੀਹ ಇಪ್ಪತ್ತು"], [21, "ikkees एकवीस"], [25, "pachees पंचवीस ਪੱਚੀ ಇಪ್ಪತ್ತೈದು"],
  [28, "अठाईस अट्ठाइस"], [29, "उन्तीस উনত্রিশ"], [30, "tees তিরিশ ਤੀਹ ಮೂವತ್ತು"], [35, "paintees पस्तीस ਪੈਂਤੀ ಮೂವತ್ತೈದು"],
  [40, "chaalees चाळीस ਚਾਲੀ ನಲವತ್ತು"], [45, "paintalees पंचेचाळीस ਪੰਤਾਲੀ ನಲವತ್ತೈದು"], [50, "pachaas पन्नास ਪੰਜਾਹ ಐವತ್ತು"],
  [60, "saath ਸੱਠ ಅರವತ್ತು"], [70, "sattar ਸੱਤਰ ಎಪ್ಪತ್ತು"], [75, "pachhattar पंच्याहत्तर ਪਚੱਤਰ ಎಪ್ಪತ್ತೈದು"], [80, "assi ऐंशी ਅੱਸੀ ಎಂಬತ್ತು"],
  [90, "nabbe नव्वद ਨੱਬੇ ತೊಂಬತ್ತು"],
];

const MULTIPLIER_WORDS: [number, string][] = [
  [100, "सौ শো শত ਸੌ hundred sau शे नूरु ನೂರು"],
  [1000, "हज़ार हजार হাজার ਹਜ਼ਾਰ ਹਜਾਰ thousand hazaar hazar hajar ಸಾವಿರ"],
  [100_000, "लाख লাখ লক্ষ ਲੱਖ lakh lac ಲಕ್ಷ"],
];

/** "dhai", "dedh": fixed. "sava", "saadhe", "paune": added to the number that follows. */
const FRACTIONS: [number, string][] = [
  [2.5, "ढाई अडीच আড়াই ਢਾਈ dhai"],
  [1.5, "डेढ़ दीड দেড় ਡੇਢ dedh"],
];
const OFFSETS: [number, string][] = [
  [0.25, "सवा সোয়া ਸਵਾ sava sawa"],
  [0.5, "साढ़े साडे সাড়ে ਸਾਢੇ saadhe sadhe"],
  [-0.25, "पौने পৌনে ਪੌਣੇ paune"],
];

const key = (word: string) => word.normalize("NFC").toLowerCase();
const table = (pairs: [number, string][]) => new Map(pairs.flatMap(([value, words]) => list(words).map((word) => [key(word), value] as const)));

export const SMALL = new Map<string, number>([
  ...table(OTHERS),
  ...[HINDI, BENGALI, ENGLISH].flatMap((words) => words.map((word, index) => [key(word), index + 1] as const)),
  ...ENGLISH_TENS.map((word, index) => [word, (index + 2) * 10] as const),
]);
export const ENGLISH_TEN_VALUES = new Set(ENGLISH_TENS.map(key));
export const MULTIPLIERS = table(MULTIPLIER_WORDS);
export const FRACTION = table(FRACTIONS);
export const OFFSET = table(OFFSETS);
/** Joined to the number before it: তিনশো, पाचशे. */
export const JOINED_HUNDRED = ["শো", "শ", "शे"];
/** Everyday words that are only sometimes numbers (one, two, "is not"), so never insisted on. */
export const UNSURE = new Set(["এক", "একটা", "দুই", "দু", "নয়", "एक", "दो", "दोन", "one", "two", "ek", "ਇੱਕ", "ਦੋ", "ಒಂದು", "ಆರು", "सात", "das", "saath"].map(key));
export const HINDI_WORDS = HINDI;
export const BENGALI_WORDS = BENGALI;
