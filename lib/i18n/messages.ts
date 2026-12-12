// WhatsApp messages and bill labels (SPEC-phone-calls 14.7), in the six languages. Figures are
// filled in from the deal record, never from the LLM. GST, CGST, SGST, IGST, HSN and GSTIN stay
// as they are: that is how they are printed on Indian bills in every language.
// Punjabi, Marathi and Kannada need native-speaker review, like the rest of the app's lines.

import type { LanguageCode } from "@/lib/languages";

export interface Messages {
  summaryAgreed: string;
  summaryDraft: string;
  total: string;
  askReply: string;
  /** Button titles: WhatsApp allows at most 20 characters. */
  confirmButton: string;
  changeButton: string;
  sellerCopy: string;
  buyerConfirmed: string;
  buyerAskedChange: string;
  thanksConfirm: string;
  thanksChange: string;
  billCaption: string;
  reminder: string;
  bill: {
    proforma: string;
    estimate: string;
    number: string;
    date: string;
    due: string;
    seller: string;
    buyer: string;
    item: string;
    quantity: string;
    rate: string;
    amount: string;
    taxable: string;
    total: string;
    payment: string;
    delivery: string;
    freight: string;
    valid: string;
    notTaxInvoice: string;
    note: string;
  };
}

const en: Messages = {
  summaryAgreed: "Deal summary from {seller}",
  summaryDraft: "Terms discussed with {seller} (not confirmed yet)",
  total: "Total: {total}",
  askReply: "Reply 1 to confirm the order, 2 to change something.",
  confirmButton: "Confirm order",
  changeButton: "Change something",
  sellerCopy: "Copy of what Setu sent to {buyer}:",
  buyerConfirmed: "{buyer} confirmed the order: {total}. Review and send the bill in Setu.",
  buyerAskedChange: "{buyer} wants to change something. Call them from Setu.",
  thanksConfirm: "Thank you. {seller} will send the bill.",
  thanksChange: "OK. {seller} will call you about the change.",
  billCaption: "{kind} {number} from {seller}",
  reminder: "Namaste {buyer}, a gentle reminder from {seller}: {amount} for bill {number} was due on {date}. Thank you.",
  bill: {
    proforma: "Proforma invoice", estimate: "Estimate", number: "No.", date: "Date", due: "Due date",
    seller: "From", buyer: "To", item: "Item", quantity: "Qty", rate: "Rate", amount: "Amount",
    taxable: "Taxable value", total: "Grand total", payment: "Payment", delivery: "Delivery", freight: "Freight",
    valid: "Valid for {days} days", notTaxInvoice: "This is not a tax invoice.", note: "Note",
  },
};

const hi: Messages = {
  summaryAgreed: "{seller} की ओर से डील का सार",
  summaryDraft: "{seller} के साथ हुई बात (अभी पक्की नहीं)",
  total: "कुल: {total}",
  askReply: "ऑर्डर पक्का करने के लिए 1, कुछ बदलने के लिए 2 लिखकर भेजिए।",
  confirmButton: "ऑर्डर पक्का करें",
  changeButton: "कुछ बदलें",
  sellerCopy: "{buyer} को सेतु ने यह भेजा:",
  buyerConfirmed: "{buyer} ने ऑर्डर पक्का किया: {total}। सेतु में बिल देखकर भेजिए।",
  buyerAskedChange: "{buyer} कुछ बदलना चाहते हैं। सेतु से उन्हें कॉल कीजिए।",
  thanksConfirm: "धन्यवाद। {seller} बिल भेजेंगे।",
  thanksChange: "ठीक है। {seller} बदलाव के लिए आपको कॉल करेंगे।",
  billCaption: "{seller} की ओर से {kind} {number}",
  reminder: "नमस्ते {buyer} जी, {seller} की ओर से याद दिलाना: बिल {number} के {amount} की तारीख {date} थी। धन्यवाद।",
  bill: {
    proforma: "प्रोफ़ॉर्मा इनवॉइस", estimate: "एस्टिमेट", number: "नंबर", date: "तारीख", due: "भुगतान की तारीख",
    seller: "विक्रेता", buyer: "खरीदार", item: "सामान", quantity: "मात्रा", rate: "रेट", amount: "रकम",
    taxable: "कर योग्य रकम", total: "कुल रकम", payment: "भुगतान", delivery: "डिलीवरी", freight: "भाड़ा",
    valid: "{days} दिन तक मान्य", notTaxInvoice: "यह टैक्स इनवॉइस नहीं है।", note: "नोट",
  },
};

const bn: Messages = {
  summaryAgreed: "{seller}-এর তরফ থেকে ডিলের সারাংশ",
  summaryDraft: "{seller}-এর সঙ্গে যা কথা হয়েছে (এখনও পাকা নয়)",
  total: "মোট: {total}",
  askReply: "অর্ডার পাকা করতে 1, কিছু বদলাতে 2 লিখে পাঠান।",
  confirmButton: "অর্ডার পাকা করুন",
  changeButton: "কিছু বদলান",
  sellerCopy: "{buyer}-কে সেতু এটা পাঠিয়েছে:",
  buyerConfirmed: "{buyer} অর্ডার পাকা করেছেন: {total}। সেতুতে বিল দেখে পাঠান।",
  buyerAskedChange: "{buyer} কিছু বদলাতে চান। সেতু থেকে ওঁকে কল করুন।",
  thanksConfirm: "ধন্যবাদ। {seller} বিল পাঠাবেন।",
  thanksChange: "ঠিক আছে। {seller} বদলের ব্যাপারে আপনাকে কল করবেন।",
  billCaption: "{seller}-এর তরফ থেকে {kind} {number}",
  reminder: "নমস্কার {buyer}, {seller}-এর তরফ থেকে মনে করিয়ে দেওয়া: বিল {number}-এর {amount} দেওয়ার তারিখ ছিল {date}। ধন্যবাদ।",
  bill: {
    proforma: "প্রোফর্মা ইনভয়েস", estimate: "এস্টিমেট", number: "নম্বর", date: "তারিখ", due: "পেমেন্টের তারিখ",
    seller: "বিক্রেতা", buyer: "ক্রেতা", item: "জিনিস", quantity: "পরিমাণ", rate: "রেট", amount: "টাকা",
    taxable: "করযোগ্য মূল্য", total: "মোট টাকা", payment: "পেমেন্ট", delivery: "ডেলিভারি", freight: "ভাড়া",
    valid: "{days} দিন পর্যন্ত বৈধ", notTaxInvoice: "এটা ট্যাক্স ইনভয়েস নয়।", note: "নোট",
  },
};

const pa: Messages = {
  summaryAgreed: "{seller} ਵੱਲੋਂ ਸੌਦੇ ਦਾ ਸਾਰ",
  summaryDraft: "{seller} ਨਾਲ ਹੋਈ ਗੱਲ (ਹਾਲੇ ਪੱਕੀ ਨਹੀਂ)",
  total: "ਕੁੱਲ: {total}",
  askReply: "ਆਰਡਰ ਪੱਕਾ ਕਰਨ ਲਈ 1, ਕੁਝ ਬਦਲਣ ਲਈ 2 ਲਿਖ ਕੇ ਭੇਜੋ।",
  confirmButton: "ਆਰਡਰ ਪੱਕਾ ਕਰੋ",
  changeButton: "ਕੁਝ ਬਦਲੋ",
  sellerCopy: "{buyer} ਨੂੰ ਸੇਤੂ ਨੇ ਇਹ ਭੇਜਿਆ:",
  buyerConfirmed: "{buyer} ਨੇ ਆਰਡਰ ਪੱਕਾ ਕੀਤਾ: {total}। ਸੇਤੂ ਵਿੱਚ ਬਿੱਲ ਵੇਖ ਕੇ ਭੇਜੋ।",
  buyerAskedChange: "{buyer} ਕੁਝ ਬਦਲਣਾ ਚਾਹੁੰਦੇ ਹਨ। ਸੇਤੂ ਤੋਂ ਉਹਨਾਂ ਨੂੰ ਕਾਲ ਕਰੋ।",
  thanksConfirm: "ਧੰਨਵਾਦ। {seller} ਬਿੱਲ ਭੇਜਣਗੇ।",
  thanksChange: "ਠੀਕ ਹੈ। {seller} ਬਦਲਾਅ ਲਈ ਤੁਹਾਨੂੰ ਕਾਲ ਕਰਨਗੇ।",
  billCaption: "{seller} ਵੱਲੋਂ {kind} {number}",
  reminder: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ {buyer} ਜੀ, {seller} ਵੱਲੋਂ ਯਾਦ ਦਿਵਾਉਣਾ: ਬਿੱਲ {number} ਦੇ {amount} ਦੀ ਤਾਰੀਖ {date} ਸੀ। ਧੰਨਵਾਦ।",
  bill: {
    proforma: "ਪ੍ਰੋਫਾਰਮਾ ਇਨਵੌਇਸ", estimate: "ਐਸਟੀਮੇਟ", number: "ਨੰਬਰ", date: "ਤਾਰੀਖ", due: "ਭੁਗਤਾਨ ਦੀ ਤਾਰੀਖ",
    seller: "ਵਿਕਰੇਤਾ", buyer: "ਖਰੀਦਦਾਰ", item: "ਸਮਾਨ", quantity: "ਮਾਤਰਾ", rate: "ਰੇਟ", amount: "ਰਕਮ",
    taxable: "ਟੈਕਸ ਯੋਗ ਰਕਮ", total: "ਕੁੱਲ ਰਕਮ", payment: "ਭੁਗਤਾਨ", delivery: "ਡਿਲੀਵਰੀ", freight: "ਭਾੜਾ",
    valid: "{days} ਦਿਨ ਤੱਕ ਜਾਇਜ਼", notTaxInvoice: "ਇਹ ਟੈਕਸ ਇਨਵੌਇਸ ਨਹੀਂ ਹੈ।", note: "ਨੋਟ",
  },
};

const mr: Messages = {
  summaryAgreed: "{seller} यांच्याकडून व्यवहाराचा सारांश",
  summaryDraft: "{seller} यांच्याशी झालेली चर्चा (अजून पक्की नाही)",
  total: "एकूण: {total}",
  askReply: "ऑर्डर पक्की करण्यासाठी 1, काही बदलण्यासाठी 2 लिहून पाठवा.",
  confirmButton: "ऑर्डर पक्की करा",
  changeButton: "काही बदला",
  sellerCopy: "{buyer} यांना सेतुने हे पाठवले:",
  buyerConfirmed: "{buyer} यांनी ऑर्डर पक्की केली: {total}. सेतुमध्ये बिल पाहून पाठवा.",
  buyerAskedChange: "{buyer} यांना काही बदलायचे आहे. सेतुमधून त्यांना कॉल करा.",
  thanksConfirm: "धन्यवाद. {seller} बिल पाठवतील.",
  thanksChange: "ठीक आहे. {seller} बदलासाठी तुम्हाला कॉल करतील.",
  billCaption: "{seller} यांच्याकडून {kind} {number}",
  reminder: "नमस्कार {buyer} जी, {seller} यांच्याकडून आठवण: बिल {number} चे {amount} {date} रोजी देय होते. धन्यवाद.",
  bill: {
    proforma: "प्रोफॉर्मा इनव्हॉइस", estimate: "एस्टिमेट", number: "क्रमांक", date: "तारीख", due: "देय तारीख",
    seller: "विक्रेता", buyer: "खरेदीदार", item: "माल", quantity: "प्रमाण", rate: "दर", amount: "रक्कम",
    taxable: "करपात्र रक्कम", total: "एकूण रक्कम", payment: "पेमेंट", delivery: "डिलिव्हरी", freight: "भाडे",
    valid: "{days} दिवस वैध", notTaxInvoice: "हे टॅक्स इनव्हॉइस नाही.", note: "टीप",
  },
};

const kn: Messages = {
  summaryAgreed: "{seller} ಅವರಿಂದ ವ್ಯವಹಾರದ ಸಾರಾಂಶ",
  summaryDraft: "{seller} ಅವರೊಂದಿಗೆ ಮಾತನಾಡಿದ್ದು (ಇನ್ನೂ ಖಚಿತವಾಗಿಲ್ಲ)",
  total: "ಒಟ್ಟು: {total}",
  askReply: "ಆರ್ಡರ್ ಖಚಿತಪಡಿಸಲು 1, ಏನಾದರೂ ಬದಲಿಸಲು 2 ಎಂದು ಉತ್ತರಿಸಿ.",
  confirmButton: "ಆರ್ಡರ್ ಖಚಿತಪಡಿಸಿ",
  changeButton: "ಏನಾದರೂ ಬದಲಿಸಿ",
  sellerCopy: "{buyer} ಅವರಿಗೆ ಸೇತು ಇದನ್ನು ಕಳುಹಿಸಿದೆ:",
  buyerConfirmed: "{buyer} ಆರ್ಡರ್ ಖಚಿತಪಡಿಸಿದ್ದಾರೆ: {total}. ಸೇತುವಿನಲ್ಲಿ ಬಿಲ್ ನೋಡಿ ಕಳುಹಿಸಿ.",
  buyerAskedChange: "{buyer} ಏನನ್ನೋ ಬದಲಿಸಲು ಬಯಸುತ್ತಾರೆ. ಸೇತುವಿನಿಂದ ಅವರಿಗೆ ಕರೆ ಮಾಡಿ.",
  thanksConfirm: "ಧನ್ಯವಾದ. {seller} ಬಿಲ್ ಕಳುಹಿಸುತ್ತಾರೆ.",
  thanksChange: "ಸರಿ. ಬದಲಾವಣೆಗಾಗಿ {seller} ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತಾರೆ.",
  billCaption: "{seller} ಅವರಿಂದ {kind} {number}",
  reminder: "ನಮಸ್ಕಾರ {buyer} ಅವರೇ, {seller} ಅವರಿಂದ ನೆನಪು: ಬಿಲ್ {number} ರ {amount} {date} ರಂದು ಬಾಕಿ ಇತ್ತು. ಧನ್ಯವಾದ.",
  bill: {
    proforma: "ಪ್ರೊಫಾರ್ಮಾ ಇನ್‌ವಾಯ್ಸ್", estimate: "ಅಂದಾಜು ಪಟ್ಟಿ", number: "ಸಂಖ್ಯೆ", date: "ದಿನಾಂಕ", due: "ಪಾವತಿ ದಿನಾಂಕ",
    seller: "ಮಾರಾಟಗಾರ", buyer: "ಖರೀದಿದಾರ", item: "ವಸ್ತು", quantity: "ಪ್ರಮಾಣ", rate: "ದರ", amount: "ಮೊತ್ತ",
    taxable: "ತೆರಿಗೆಗೆ ಒಳಪಡುವ ಮೊತ್ತ", total: "ಒಟ್ಟು ಮೊತ್ತ", payment: "ಪಾವತಿ", delivery: "ಡೆಲಿವರಿ", freight: "ಸಾಗಣೆ ವೆಚ್ಚ",
    valid: "{days} ದಿನಗಳವರೆಗೆ ಮಾನ್ಯ", notTaxInvoice: "ಇದು ತೆರಿಗೆ ಇನ್‌ವಾಯ್ಸ್ ಅಲ್ಲ.", note: "ಟಿಪ್ಪಣಿ",
  },
};

export const MESSAGES: Record<LanguageCode, Messages> = { "en-IN": en, "hi-IN": hi, "bn-IN": bn, "pa-IN": pa, "mr-IN": mr, "kn-IN": kn };
