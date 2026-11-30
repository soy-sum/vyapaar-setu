// On-screen labels for the deal card, read-back and quotation.
// Punjabi, Marathi and Kannada need native-speaker review (see NEEDS_NATIVE_REVIEW).

import type { LanguageCode } from "@/lib/languages";

const en = {
  dealCard: "Deal card",
  emptyCard: "Products, quantities and prices fill in here as you talk.",
  status: {
    heard: "Heard", needs_clarification: "Unclear", conflict: "Which one?",
    awaiting_confirmation: "To confirm", confirmed: "Confirmed",
  },
  quotation: "Quotation",
  seller: "Seller",
  buyer: "Buyer",
  subtotal: "Subtotal",
  gst: "GST 18%",
  gstIncluded: "GST 18% (included)",
  total: "Grand total",
  priceHistory: "Price history",
  confirmedAt: "Terms confirmed by both parties on call at {time}",
  transcript: "View transcript",
  readBack: "Final terms",
  saidYes: "You confirmed",
  waitingYes: "Waiting for your yes",
  dealDone: "Deal confirmed",
  approve: "Approve and send quotation",
  privateNote: "Only you can see this",
  numbersCorrected: "Numbers corrected",
};

export type Labels = typeof en;

const hi: Labels = {
  dealCard: "डील कार्ड",
  emptyCard: "बात होते ही प्रोडक्ट, मात्रा और रेट यहाँ भरते जाएँगे।",
  status: {
    heard: "सुना", needs_clarification: "साफ़ नहीं", conflict: "कौन सा?",
    awaiting_confirmation: "पुष्टि बाकी", confirmed: "पक्का",
  },
  quotation: "कोटेशन",
  seller: "विक्रेता",
  buyer: "खरीदार",
  subtotal: "उप-योग",
  gst: "GST 18%",
  gstIncluded: "GST 18% (शामिल)",
  total: "कुल राशि",
  priceHistory: "रेट का सफ़र",
  confirmedAt: "दोनों पक्षों ने कॉल पर {time} बजे शर्तें पक्की कीं",
  transcript: "बातचीत देखें",
  readBack: "फाइनल शर्तें",
  saidYes: "आपने पक्का किया",
  waitingYes: "आपकी हाँ का इंतज़ार",
  dealDone: "डील पक्की",
  approve: "मंज़ूर करें और कोटेशन भेजें",
  privateNote: "सिर्फ़ आपको दिख रहा है",
  numbersCorrected: "संख्या ठीक की गई",
};

const bn: Labels = {
  dealCard: "ডিল কার্ড",
  emptyCard: "কথা বলার সঙ্গে সঙ্গে প্রোডাক্ট, পরিমাণ আর দাম এখানে ভরে যাবে।",
  status: {
    heard: "শোনা হয়েছে", needs_clarification: "পরিষ্কার নয়", conflict: "কোনটা?",
    awaiting_confirmation: "নিশ্চিত করা বাকি", confirmed: "পাকা",
  },
  quotation: "কোটেশন",
  seller: "বিক্রেতা",
  buyer: "ক্রেতা",
  subtotal: "উপমোট",
  gst: "GST 18%",
  gstIncluded: "GST 18% (সহ)",
  total: "সর্বমোট",
  priceHistory: "দামের পরিবর্তন",
  confirmedAt: "কলে {time}-এ দুই পক্ষই শর্ত নিশ্চিত করেছে",
  transcript: "কথোপকথন দেখুন",
  readBack: "ফাইনাল শর্ত",
  saidYes: "আপনি নিশ্চিত করেছেন",
  waitingYes: "আপনার হ্যাঁ-এর অপেক্ষায়",
  dealDone: "ডিল পাকা",
  approve: "অনুমোদন করে কোটেশন পাঠান",
  privateNote: "শুধু আপনি দেখতে পাচ্ছেন",
  numbersCorrected: "সংখ্যা ঠিক করা হয়েছে",
};

const pa: Labels = {
  dealCard: "ਡੀਲ ਕਾਰਡ",
  emptyCard: "ਗੱਲ ਹੁੰਦੇ ਹੀ ਪ੍ਰੋਡਕਟ, ਮਾਤਰਾ ਅਤੇ ਰੇਟ ਇੱਥੇ ਭਰਦੇ ਜਾਣਗੇ।",
  status: {
    heard: "ਸੁਣਿਆ", needs_clarification: "ਸਾਫ਼ ਨਹੀਂ", conflict: "ਕਿਹੜਾ?",
    awaiting_confirmation: "ਪੁਸ਼ਟੀ ਬਾਕੀ", confirmed: "ਪੱਕਾ",
  },
  quotation: "ਕੋਟੇਸ਼ਨ",
  seller: "ਵਿਕਰੇਤਾ",
  buyer: "ਖਰੀਦਦਾਰ",
  subtotal: "ਉਪ-ਜੋੜ",
  gst: "GST 18%",
  gstIncluded: "GST 18% (ਸ਼ਾਮਲ)",
  total: "ਕੁੱਲ ਰਕਮ",
  priceHistory: "ਰੇਟ ਦਾ ਸਫ਼ਰ",
  confirmedAt: "ਦੋਵਾਂ ਧਿਰਾਂ ਨੇ ਕਾਲ 'ਤੇ {time} ਵਜੇ ਸ਼ਰਤਾਂ ਪੱਕੀਆਂ ਕੀਤੀਆਂ",
  transcript: "ਗੱਲਬਾਤ ਵੇਖੋ",
  readBack: "ਫਾਈਨਲ ਸ਼ਰਤਾਂ",
  saidYes: "ਤੁਸੀਂ ਪੱਕਾ ਕੀਤਾ",
  waitingYes: "ਤੁਹਾਡੀ ਹਾਂ ਦੀ ਉਡੀਕ",
  dealDone: "ਡੀਲ ਪੱਕੀ",
  approve: "ਮਨਜ਼ੂਰ ਕਰੋ ਅਤੇ ਕੋਟੇਸ਼ਨ ਭੇਜੋ",
  privateNote: "ਸਿਰਫ਼ ਤੁਹਾਨੂੰ ਦਿਸ ਰਿਹਾ ਹੈ",
  numbersCorrected: "ਅੰਕ ਠੀਕ ਕੀਤੇ ਗਏ",
};

const mr: Labels = {
  dealCard: "डील कार्ड",
  emptyCard: "बोलताना प्रॉडक्ट, प्रमाण आणि दर इथे भरत जातील.",
  status: {
    heard: "ऐकले", needs_clarification: "स्पष्ट नाही", conflict: "कोणते?",
    awaiting_confirmation: "पुष्टी बाकी", confirmed: "पक्के",
  },
  quotation: "कोटेशन",
  seller: "विक्रेता",
  buyer: "खरेदीदार",
  subtotal: "उपएकूण",
  gst: "GST 18%",
  gstIncluded: "GST 18% (समाविष्ट)",
  total: "एकूण रक्कम",
  priceHistory: "दरातील बदल",
  confirmedAt: "दोन्ही बाजूंनी कॉलवर {time} वाजता अटी पक्क्या केल्या",
  transcript: "संभाषण पाहा",
  readBack: "फायनल अटी",
  saidYes: "तुम्ही पक्के केले",
  waitingYes: "तुमच्या होकाराची वाट",
  dealDone: "डील पक्की",
  approve: "मंजूर करा आणि कोटेशन पाठवा",
  privateNote: "फक्त तुम्हालाच दिसत आहे",
  numbersCorrected: "आकडे दुरुस्त केले",
};

const kn: Labels = {
  dealCard: "ಡೀಲ್ ಕಾರ್ಡ್",
  emptyCard: "ಮಾತನಾಡುತ್ತಿದ್ದಂತೆ ಪ್ರಾಡಕ್ಟ್, ಪ್ರಮಾಣ ಮತ್ತು ದರ ಇಲ್ಲಿ ತುಂಬುತ್ತವೆ.",
  status: {
    heard: "ಕೇಳಿಸಿತು", needs_clarification: "ಸ್ಪಷ್ಟವಿಲ್ಲ", conflict: "ಯಾವುದು?",
    awaiting_confirmation: "ಖಚಿತತೆ ಬಾಕಿ", confirmed: "ಖಚಿತ",
  },
  quotation: "ಕೊಟೇಶನ್",
  seller: "ಮಾರಾಟಗಾರ",
  buyer: "ಖರೀದಿದಾರ",
  subtotal: "ಉಪಮೊತ್ತ",
  gst: "GST 18%",
  gstIncluded: "GST 18% (ಸೇರಿದೆ)",
  total: "ಒಟ್ಟು ಮೊತ್ತ",
  priceHistory: "ದರ ಬದಲಾವಣೆ",
  confirmedAt: "ಕರೆಯಲ್ಲಿ {time}ಕ್ಕೆ ಎರಡೂ ಕಡೆಯವರು ಷರತ್ತುಗಳನ್ನು ಖಚಿತಪಡಿಸಿದರು",
  transcript: "ಸಂಭಾಷಣೆ ನೋಡಿ",
  readBack: "ಅಂತಿಮ ಷರತ್ತುಗಳು",
  saidYes: "ನೀವು ಖಚಿತಪಡಿಸಿದಿರಿ",
  waitingYes: "ನಿಮ್ಮ ಒಪ್ಪಿಗೆಗಾಗಿ ಕಾಯಲಾಗುತ್ತಿದೆ",
  dealDone: "ಡೀಲ್ ಖಚಿತ",
  approve: "ಅನುಮೋದಿಸಿ ಕೊಟೇಶನ್ ಕಳುಹಿಸಿ",
  privateNote: "ನಿಮಗೆ ಮಾತ್ರ ಕಾಣುತ್ತದೆ",
  numbersCorrected: "ಸಂಖ್ಯೆ ಸರಿಪಡಿಸಲಾಗಿದೆ",
};

export const LABELS: Record<LanguageCode, Labels> = {
  "en-IN": en, "hi-IN": hi, "bn-IN": bn, "pa-IN": pa, "mr-IN": mr, "kn-IN": kn,
};
