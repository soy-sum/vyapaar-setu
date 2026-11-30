// On-screen labels for the deal card, read-back and quotation. Tamil needs a native check.

import type { LanguageCode } from "@/lib/languages";
import type { FieldStatus } from "./types";

export interface Labels {
  dealCard: string;
  emptyCard: string;
  status: Record<Exclude<FieldStatus, "empty">, string>;
  quotation: string;
  date: string;
  seller: string;
  buyer: string;
  subtotal: string;
  gst: string;
  gstIncluded: string;
  total: string;
  priceHistory: string;
  confirmedAt: (time: string) => string;
  transcript: string;
  readBack: string;
  saidYes: string;
  waitingYes: string;
  dealDone: string;
  approve: string;
  privateNote: string;
}

const hi: Labels = {
  dealCard: "डील कार्ड",
  emptyCard: "बात होते ही प्रोडक्ट, मात्रा और रेट यहाँ भरते जाएँगे।",
  status: {
    heard: "सुना",
    needs_clarification: "साफ़ नहीं",
    conflict: "कौन सा?",
    awaiting_confirmation: "पुष्टि बाकी",
    confirmed: "पक्का",
  },
  quotation: "कोटेशन",
  date: "तारीख",
  seller: "विक्रेता",
  buyer: "खरीदार",
  subtotal: "उप-योग",
  gst: "GST 18%",
  gstIncluded: "GST 18% (शामिल)",
  total: "कुल राशि",
  priceHistory: "रेट का सफ़र",
  confirmedAt: (time) => `दोनों पक्षों ने कॉल पर ${time} बजे शर्तें पक्की कीं`,
  transcript: "बातचीत देखें",
  readBack: "फाइनल शर्तें",
  saidYes: "आपने पक्का किया",
  waitingYes: "आपकी हाँ का इंतज़ार",
  dealDone: "डील पक्की",
  approve: "मंज़ूर करें और कोटेशन भेजें",
  privateNote: "सिर्फ़ आपको दिख रहा है",
};

const ta: Labels = {
  dealCard: "ஒப்பந்த அட்டை",
  emptyCard: "பேசும்போது பொருள், எண்ணிக்கை, விலை இங்கே நிரம்பும்.",
  status: {
    heard: "கேட்டது",
    needs_clarification: "தெளிவில்லை",
    conflict: "எது?",
    awaiting_confirmation: "உறுதி தேவை",
    confirmed: "உறுதி",
  },
  quotation: "விலைப்புள்ளி",
  date: "தேதி",
  seller: "விற்பவர்",
  buyer: "வாங்குபவர்",
  subtotal: "கூட்டுத்தொகை",
  gst: "GST 18%",
  gstIncluded: "GST 18% (உட்பட)",
  total: "மொத்தத் தொகை",
  priceHistory: "விலை மாற்றம்",
  confirmedAt: (time) => `இரு தரப்பும் அழைப்பில் ${time} மணிக்கு உறுதி செய்த விதிமுறைகள்`,
  transcript: "உரையாடலைப் பார்க்க",
  readBack: "இறுதி விதிமுறைகள்",
  saidYes: "நீங்கள் உறுதி செய்தீர்கள்",
  waitingYes: "உங்கள் உறுதிக்காகக் காத்திருக்கிறது",
  dealDone: "ஒப்பந்தம் உறுதி",
  approve: "ஒப்புதல் அளித்து விலைப்புள்ளி அனுப்பு",
  privateNote: "உங்களுக்கு மட்டும் தெரியும்",
};

const en: Labels = {
  dealCard: "Deal card",
  emptyCard: "Products, quantities and prices fill in here as you talk.",
  status: {
    heard: "Heard",
    needs_clarification: "Unclear",
    conflict: "Which one?",
    awaiting_confirmation: "To confirm",
    confirmed: "Confirmed",
  },
  quotation: "Quotation",
  date: "Date",
  seller: "Seller",
  buyer: "Buyer",
  subtotal: "Subtotal",
  gst: "GST 18%",
  gstIncluded: "GST 18% (included)",
  total: "Grand total",
  priceHistory: "Price history",
  confirmedAt: (time) => `Terms confirmed by both parties on call at ${time}`,
  transcript: "View transcript",
  readBack: "Final terms",
  saidYes: "You confirmed",
  waitingYes: "Waiting for your yes",
  dealDone: "Deal confirmed",
  approve: "Approve and send quotation",
  privateNote: "Only you can see this",
};

export function labelsFor(language: LanguageCode): Labels {
  if (language === "hi-IN") return hi;
  if (language === "ta-IN") return ta;
  return en;
}
