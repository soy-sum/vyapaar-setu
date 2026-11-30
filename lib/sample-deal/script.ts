import { parseExtraction } from "@/lib/deal/extraction";
import type { Extraction, Party } from "@/lib/deal/types";
import type { LanguageCode } from "@/lib/languages";

interface StepBase {
  id: string;
  side: Party;
  lang: LanguageCode;
  /** What the speaker says, in their own script. Empty for the mumble. */
  spokenText: string;
}

export type SampleStep =
  | (StepBase & { kind: "consent" })
  | (StepBase & { kind: "turn"; extraction: Extraction })
  /** A turn the microphone could not make out. */
  | (StepBase & { kind: "unclear" });

export const SAMPLE_LANGUAGES: Record<Party, LanguageCode> = { seller: "hi-IN", buyer: "bn-IN" };

type Understood = {
  intent: Extraction["intent"];
  items?: Partial<Extraction["items"][number]>[];
  terms?: Partial<Extraction["terms"]>;
};

function turn(id: string, side: Party, spokenText: string, translatedText: string, english: string, understood: Understood): SampleStep {
  return {
    kind: "turn",
    id,
    side,
    lang: SAMPLE_LANGUAGES[side],
    spokenText,
    // Same shape and same safety checks as a live interpreter reply.
    extraction: parseExtraction({
      ...understood,
      transcript_clean: spokenText,
      translation: translatedText,
      translation_english: english,
      llm_confidence: 0.95,
    }),
  };
}

// SPEC section 4. Only the words and what was understood are scripted: every question,
// warning, read-back and total comes from the real deal engine.
export const SAMPLE_SCRIPT: SampleStep[] = [
  { kind: "consent", id: "0-seller", side: "seller", lang: "hi-IN", spokenText: "हाँ, शुरू करें।" },
  { kind: "consent", id: "0-buyer", side: "buyer", lang: "bn-IN", spokenText: "হ্যাঁ, শুরু করুন।" },
  turn(
    "1", "buyer",
    "নমস্কার। আমার 6013 ওয়েল্ডিং ইলেকট্রোড লাগবে। 2.5 mm তিনশো বক্স, আর 3.15 mm দুশো বক্স। দাম কত?",
    "नमस्ते। मुझे 6013 वेल्डिंग इलेक्ट्रोड चाहिए। 2.5 mm तीन सौ बॉक्स, और 3.15 mm दो सौ बॉक्स। रेट क्या है?",
    "Hello. I need 6013 welding electrodes. 2.5 mm, 300 boxes; 3.15 mm, 200 boxes. What is the price?",
    {
      intent: "request",
      items: [
        { product_code: "E6013", size_mm: 2.5, quantity: 300, quantity_unit: "box", raw_number_text: "তিনশো" },
        { product_code: "E6013", size_mm: 3.15, quantity: 200, quantity_unit: "box", raw_number_text: "দুশো" },
      ],
    },
  ),
  turn(
    "2", "seller",
    "2.5 एमएम का पंद्रह सौ और 3.15 का चौदह सौ पचास।",
    "2.5 mm ₹1,500 আর 3.15 mm ₹1,450।",
    "2.5 mm at 1500 and 3.15 at 1450.",
    {
      intent: "offer",
      items: [
        { size_mm: 2.5, price: 1500, raw_number_text: "पंद्रह सौ" },
        { size_mm: 3.15, price: 1450, raw_number_text: "चौदह सौ पचास" },
      ],
    },
  ),
  turn("3", "seller", "प्रति बॉक्स।", "প্রতি বক্স।", "Per box.", {
    intent: "clarification_answer",
    items: [{ price_unit: "per_box" }],
  }),
  turn(
    "4", "buyer",
    "দামটা বেশি। 3.15 mm-এর জন্য প্রতি বক্স ₹1,380 দেব। পঁয়তাল্লিশ দিনের ক্রেডিট চাই।",
    "रेट ज़्यादा है। 3.15 mm का ₹1,380 प्रति बॉक्स दूँगा। पैंतालीस दिन का क्रेडिट चाहिए।",
    "The price is high. I will give 1380 per box for 3.15 mm. I need 45 days credit.",
    {
      intent: "counter_offer",
      items: [{ size_mm: 3.15, price: 1380, price_unit: "per_box", raw_number_text: "₹1,380" }],
      terms: { credit_days: 45 },
    },
  ),
  turn(
    "5", "seller",
    "3.15 का चौदह सौ दस, 2.5 का चौदह सौ अस्सी। क्रेडिट तीस दिन।",
    "3.15 mm ₹1,410, 2.5 mm ₹1,480। ক্রেডিট ত্রিশ দিন।",
    "3.15 at 1410, 2.5 at 1480. Credit 30 days.",
    {
      intent: "counter_offer",
      items: [
        { size_mm: 3.15, price: 1410, raw_number_text: "चौदह सौ दस" },
        { size_mm: 2.5, price: 1480, raw_number_text: "चौदह सौ अस्सी" },
      ],
      terms: { credit_days: 30 },
    },
  ),
  { kind: "unclear", id: "6", side: "buyer", lang: "bn-IN", spokenText: "" },
  turn(
    "7", "buyer",
    "ঠিক আছে। ভাড়া আমি দেব। সাত দিনের মধ্যে ডেলিভারি চাই।",
    "ठीक है। भाड़ा मैं दूँगा। सात दिन में डिलीवरी चाहिए।",
    "Okay. I will pay the freight. I need delivery in seven days.",
    { intent: "accept", terms: { freight_paid_by: "buyer", delivery_days: 7 } },
  ),
  turn(
    "8", "seller",
    "ठीक है, सात दिन में डिलीवरी। पक्का।",
    "ঠিক আছে, সাত দিনে ডেলিভারি। পাকা।",
    "Okay, delivery in seven days. Final.",
    { intent: "close", terms: { delivery_days: 7 } },
  ),
  turn("9-seller", "seller", "हाँ, पक्का।", "হ্যাঁ, পাকা।", "Yes, confirmed.", { intent: "confirm_yes" }),
  turn("9-buyer", "buyer", "হ্যাঁ, পাকা।", "हाँ, पक्का।", "Yes, confirmed.", { intent: "confirm_yes" }),
];
