// Every word Setu says, as plain templates with {placeholders}. Never written by the LLM.
// Hindi and Bengali follow docs/SPEC.md sections 4, 6.5 and 7; a test compares them.

import type { LanguageCode } from "@/lib/languages";

/** Written for this project and not yet checked by a native speaker. */
export const NEEDS_NATIVE_REVIEW: readonly LanguageCode[] = ["pa-IN", "mr-IN", "kn-IN"];

const en = {
  greeting: "Hello, I am Setu. AI is translating this call and the deal terms will be noted. Shall we start?",
  didntCatch: "Sorry, could you say that once more?",
  moveCloser: "Please hold the phone closer.",
  unitAmbiguity: "₹{p} — per box or per kg?",
  implausibleUnit: "You said {said}. Did you mean {suggested}?",
  quantityUnit: "{quantity} — boxes or kg?",
  whichItem: "Which product and size is that for?",
  missingField: "{field} is not settled yet. What should it be?",
  pickProduct: "Which product is \"{said}\"? Pick it on your screen, or say the product and size.",
  conflict: "You said {old} before, and now {new}. Which is final?",
  whatToChange: "What should change?",
  readBackEnding: "Do you confirm?",
  confirmed: "Thank you, the deal is confirmed.",
  turnLimit: "The demo limit is reached. Please try the sample deal.",
  floorNudge: "{offer} is below your floor price of {floor} ({product})",
  notInCatalogue: "{product} is not in your catalogue, so its floor price cannot be checked",

  readBack: "Final terms: {items}. Total {subtotal}, {gst}. {credit}, {freight}, {delivery}. {ending}",
  readBackItem: "{product}, {quantity}, {price}",
  price: "{amount} {unit}",
  linePrice: "{label} at {price}",
  lineQuantity: "{label}, {quantity}",
  /** The seller tapped Accept on the buyer's price. */
  offerAccepted: "{name} accepts: {item}.",
  days: "{days} days",
  credit: "credit {days} days",
  delivery: "delivery in {days} days",
  /** Said only to whoever is paying. */
  freightYou: "freight on your side",
  freightBuyer: "freight paid by the buyer",
  freightSeller: "freight paid by the seller",
  gstExtra: "GST {percent} extra",
  gstIncluded: "GST {percent} included",
  and: " and ",
  sentenceEnd: ".",

  units: { box: "box", kg: "kg", packet: "packet", piece: "piece" },
  perUnit: { per_box: "per box", per_kg: "per kg", per_packet: "per packet", per_piece: "per piece" },
  // Phone calls (SPEC-phone-calls 14.5)
  paymentAdvance: "payment in advance",
  paymentOnDelivery: "payment on delivery",
  deliveryTo: "{delivery} to {place}",
  gstQuestion: "GST: on top of the price, or included in it?",
  paymentQuestion: "When is payment? In advance, on delivery, or how many days of credit?",
  placeQuestion: "Where should the goods be delivered?",
  fields: {
    items: "Product", product: "Product", size: "Size", quantity: "Quantity", price: "Price",
    creditDays: "Credit", freightPaidBy: "Freight", deliveryDays: "Delivery time", gst: "GST", paymentTerms: "Payment", deliveryPlace: "Delivery place",
  },
};

export type SetuLines = typeof en;

const hi: SetuLines = {
  greeting: "नमस्ते, मैं सेतु हूँ। यह कॉल AI से अनुवाद हो रही है और डील की बातें नोट की जाएँगी। शुरू करें?",
  didntCatch: "माफ़ कीजिए, एक बार फिर बोलिए?",
  moveCloser: "फ़ोन पास रखकर बोलिए।",
  unitAmbiguity: "₹{p} — प्रति बॉक्स या प्रति किलो?",
  implausibleUnit: "आपने {said} कहा। क्या {suggested} कहना था?",
  quantityUnit: "{quantity} — बॉक्स या किलो?",
  whichItem: "किस प्रोडक्ट और साइज़ की बात है?",
  missingField: "{field} अभी तय नहीं हुआ है। क्या रखें?",
  pickProduct: "\"{said}\" कौन सा प्रोडक्ट है? स्क्रीन पर चुनिए, या प्रोडक्ट और साइज़ बताइए।",
  conflict: "पहले {old} कहा था, अब {new}। कौन सा फाइनल है?",
  whatToChange: "क्या बदलना है?",
  readBackEnding: "पक्का?",
  confirmed: "धन्यवाद, डील पक्की हो गई।",
  turnLimit: "डेमो की सीमा पूरी हो गई। सैंपल डील आज़माइए।",
  floorNudge: "{offer} आपकी न्यूनतम कीमत {floor} से कम है ({product})",
  notInCatalogue: "{product} आपके कैटलॉग में नहीं है, इसलिए न्यूनतम कीमत जाँची नहीं जा सकती",

  readBack: "फाइनल शर्तें: {items}। कुल {subtotal}, {gst}। {credit}, {freight}, {delivery}। {ending}",
  readBackItem: "{product}, {quantity}, {price}",
  price: "{amount} {unit}",
  linePrice: "{label} {price}",
  lineQuantity: "{label}, {quantity}",
  offerAccepted: "{name} को मंज़ूर है: {item}।",
  days: "{days} दिन",
  credit: "क्रेडिट {days} दिन",
  delivery: "डिलीवरी {days} दिन में",
  freightYou: "भाड़ा आपकी तरफ़ से",
  freightBuyer: "भाड़ा खरीदार की तरफ़ से",
  freightSeller: "भाड़ा विक्रेता की तरफ़ से",
  gstExtra: "GST {percent} अलग",
  gstIncluded: "GST {percent} शामिल",
  and: " और ",
  sentenceEnd: "।",

  units: { box: "बॉक्स", kg: "किलो", packet: "पैकेट", piece: "नग" },
  perUnit: { per_box: "प्रति बॉक्स", per_kg: "प्रति किलो", per_packet: "प्रति पैकेट", per_piece: "प्रति नग" },
  // Phone calls (SPEC-phone-calls 14.5)
  paymentAdvance: "पेमेंट एडवांस",
  paymentOnDelivery: "पेमेंट डिलीवरी पर",
  deliveryTo: "{delivery}, {place}",
  gstQuestion: "GST अलग या शामिल?",
  paymentQuestion: "पेमेंट कब तक? एडवांस, डिलीवरी पर, या कितने दिन का क्रेडिट?",
  placeQuestion: "डिलीवरी कहाँ करनी है?",
  fields: {
    items: "प्रोडक्ट", product: "प्रोडक्ट", size: "साइज़", quantity: "मात्रा", price: "रेट",
    creditDays: "क्रेडिट", freightPaidBy: "भाड़ा", deliveryDays: "डिलीवरी का समय", gst: "GST", paymentTerms: "पेमेंट", deliveryPlace: "डिलीवरी की जगह",
  },
};

const bn: SetuLines = {
  greeting: "নমস্কার, আমি সেতু। এই কলটি AI দিয়ে অনুবাদ হচ্ছে, আর ডিলের কথাগুলো নোট করা হবে। শুরু করব?",
  didntCatch: "দুঃখিত, আরেকবার বলবেন?",
  moveCloser: "ফোনটা কাছে রেখে বলুন।",
  unitAmbiguity: "₹{p} — প্রতি বক্স না প্রতি কেজি?",
  implausibleUnit: "আপনি {said} বলেছেন। {suggested} বলতে চেয়েছিলেন?",
  quantityUnit: "{quantity} — বক্স না কেজি?",
  whichItem: "কোন প্রোডাক্ট আর কোন সাইজ?",
  missingField: "{field} এখনও ঠিক হয়নি। কী রাখব?",
  pickProduct: "\"{said}\" কোন প্রোডাক্ট? স্ক্রিনে বেছে নিন, অথবা প্রোডাক্ট আর সাইজ বলুন।",
  conflict: "আগে {old} বলেছিলেন, এখন {new}। কোনটা ফাইনাল?",
  whatToChange: "কী বদলাতে হবে?",
  readBackEnding: "আপনি নিশ্চিত করছেন?",
  confirmed: "ধন্যবাদ, ডিল পাকা হয়ে গেল।",
  turnLimit: "ডেমোর সীমা শেষ। স্যাম্পল ডিলটা চেষ্টা করুন।",
  floorNudge: "{offer} আপনার সর্বনিম্ন দাম {floor}-এর চেয়ে কম ({product})",
  notInCatalogue: "{product} আপনার ক্যাটালগে নেই, তাই সর্বনিম্ন দাম যাচাই করা যাচ্ছে না",

  readBack: "ফাইনাল শর্ত: {items}। মোট {subtotal}, {gst}। {credit}, {freight}, {delivery}। {ending}",
  readBackItem: "{product}, {quantity}, {price}",
  price: "{unit} {amount}",
  linePrice: "{label} {price}",
  lineQuantity: "{label}, {quantity}",
  offerAccepted: "{name} মেনে নিয়েছেন: {item}।",
  days: "{days} দিন",
  credit: "ক্রেডিট {days} দিন",
  delivery: "ডেলিভারি {days} দিনে",
  freightYou: "ভাড়া আপনার দিক থেকে",
  freightBuyer: "ভাড়া ক্রেতার দিক থেকে",
  freightSeller: "ভাড়া বিক্রেতার দিক থেকে",
  gstExtra: "GST {percent} আলাদা",
  gstIncluded: "GST {percent} সহ",
  and: " আর ",
  sentenceEnd: "।",

  units: { box: "বক্স", kg: "কেজি", packet: "প্যাকেট", piece: "পিস" },
  perUnit: { per_box: "প্রতি বক্স", per_kg: "প্রতি কেজি", per_packet: "প্রতি প্যাকেট", per_piece: "প্রতি পিস" },
  // Phone calls (SPEC-phone-calls 14.5)
  paymentAdvance: "পেমেন্ট অ্যাডভান্স",
  paymentOnDelivery: "পেমেন্ট ডেলিভারিতে",
  deliveryTo: "{delivery}, {place}",
  gstQuestion: "GST আলাদা না দামের মধ্যে?",
  paymentQuestion: "পেমেন্ট কবে? অ্যাডভান্স, ডেলিভারিতে, না কত দিনের ক্রেডিট?",
  placeQuestion: "ডেলিভারি কোথায় হবে?",
  fields: {
    items: "প্রোডাক্ট", product: "প্রোডাক্ট", size: "সাইজ", quantity: "পরিমাণ", price: "দাম",
    creditDays: "ক্রেডিট", freightPaidBy: "ভাড়া", deliveryDays: "ডেলিভারির সময়", gst: "GST", paymentTerms: "পেমেন্ট", deliveryPlace: "ডেলিভারির জায়গা",
  },
};

// Punjabi: needs native-speaker review.
const pa: SetuLines = {
  greeting: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਮੈਂ ਸੇਤੂ ਹਾਂ। ਇਹ ਕਾਲ AI ਰਾਹੀਂ ਅਨੁਵਾਦ ਹੋ ਰਹੀ ਹੈ ਅਤੇ ਡੀਲ ਦੀਆਂ ਗੱਲਾਂ ਨੋਟ ਕੀਤੀਆਂ ਜਾਣਗੀਆਂ। ਸ਼ੁਰੂ ਕਰੀਏ?",
  didntCatch: "ਮਾਫ਼ ਕਰਨਾ, ਇੱਕ ਵਾਰ ਫਿਰ ਬੋਲੋਗੇ?",
  moveCloser: "ਫ਼ੋਨ ਨੇੜੇ ਰੱਖ ਕੇ ਬੋਲੋ।",
  unitAmbiguity: "₹{p} — ਪ੍ਰਤੀ ਬਾਕਸ ਜਾਂ ਪ੍ਰਤੀ ਕਿਲੋ?",
  implausibleUnit: "ਤੁਸੀਂ {said} ਕਿਹਾ। ਕੀ {suggested} ਕਹਿਣਾ ਸੀ?",
  quantityUnit: "{quantity} — ਬਾਕਸ ਜਾਂ ਕਿਲੋ?",
  whichItem: "ਕਿਹੜੇ ਪ੍ਰੋਡਕਟ ਅਤੇ ਕਿਹੜੇ ਸਾਈਜ਼ ਦੀ ਗੱਲ ਹੈ?",
  missingField: "{field} ਅਜੇ ਤੈਅ ਨਹੀਂ ਹੋਇਆ। ਕੀ ਰੱਖੀਏ?",
  pickProduct: "\"{said}\" ਕਿਹੜਾ ਪ੍ਰੋਡਕਟ ਹੈ? ਸਕਰੀਨ 'ਤੇ ਚੁਣੋ, ਜਾਂ ਪ੍ਰੋਡਕਟ ਅਤੇ ਸਾਈਜ਼ ਦੱਸੋ।",
  conflict: "ਪਹਿਲਾਂ {old} ਕਿਹਾ ਸੀ, ਹੁਣ {new}। ਕਿਹੜਾ ਫਾਈਨਲ ਹੈ?",
  whatToChange: "ਕੀ ਬਦਲਣਾ ਹੈ?",
  readBackEnding: "ਪੱਕਾ?",
  confirmed: "ਧੰਨਵਾਦ, ਡੀਲ ਪੱਕੀ ਹੋ ਗਈ।",
  turnLimit: "ਡੈਮੋ ਦੀ ਹੱਦ ਪੂਰੀ ਹੋ ਗਈ। ਸੈਂਪਲ ਡੀਲ ਅਜ਼ਮਾਓ।",
  floorNudge: "{offer} ਤੁਹਾਡੀ ਘੱਟੋ-ਘੱਟ ਕੀਮਤ {floor} ਤੋਂ ਘੱਟ ਹੈ ({product})",
  notInCatalogue: "{product} ਤੁਹਾਡੇ ਕੈਟਾਲਾਗ ਵਿੱਚ ਨਹੀਂ ਹੈ, ਇਸ ਲਈ ਘੱਟੋ-ਘੱਟ ਕੀਮਤ ਜਾਂਚੀ ਨਹੀਂ ਜਾ ਸਕਦੀ",

  readBack: "ਫਾਈਨਲ ਸ਼ਰਤਾਂ: {items}। ਕੁੱਲ {subtotal}, {gst}। {credit}, {freight}, {delivery}। {ending}",
  readBackItem: "{product}, {quantity}, {price}",
  price: "{amount} {unit}",
  linePrice: "{label} {price}",
  lineQuantity: "{label}, {quantity}",
  offerAccepted: "{name} ਨੂੰ ਮਨਜ਼ੂਰ ਹੈ: {item}।",
  days: "{days} ਦਿਨ",
  credit: "ਕ੍ਰੈਡਿਟ {days} ਦਿਨ",
  delivery: "ਡਿਲੀਵਰੀ {days} ਦਿਨਾਂ ਵਿੱਚ",
  freightYou: "ਭਾੜਾ ਤੁਹਾਡੇ ਵੱਲੋਂ",
  freightBuyer: "ਭਾੜਾ ਖਰੀਦਦਾਰ ਵੱਲੋਂ",
  freightSeller: "ਭਾੜਾ ਵਿਕਰੇਤਾ ਵੱਲੋਂ",
  gstExtra: "GST {percent} ਵੱਖਰਾ",
  gstIncluded: "GST {percent} ਸ਼ਾਮਲ",
  and: " ਅਤੇ ",
  sentenceEnd: "।",

  units: { box: "ਬਾਕਸ", kg: "ਕਿਲੋ", packet: "ਪੈਕੇਟ", piece: "ਨਗ" },
  perUnit: { per_box: "ਪ੍ਰਤੀ ਬਾਕਸ", per_kg: "ਪ੍ਰਤੀ ਕਿਲੋ", per_packet: "ਪ੍ਰਤੀ ਪੈਕੇਟ", per_piece: "ਪ੍ਰਤੀ ਨਗ" },
  // Phone calls (SPEC-phone-calls 14.5)
  paymentAdvance: "ਪੇਮੈਂਟ ਐਡਵਾਂਸ",
  paymentOnDelivery: "ਪੇਮੈਂਟ ਡਿਲੀਵਰੀ 'ਤੇ",
  deliveryTo: "{delivery}, {place}",
  gstQuestion: "GST ਵੱਖਰਾ ਜਾਂ ਸ਼ਾਮਲ?",
  paymentQuestion: "ਪੇਮੈਂਟ ਕਦੋਂ? ਐਡਵਾਂਸ, ਡਿਲੀਵਰੀ 'ਤੇ, ਜਾਂ ਕਿੰਨੇ ਦਿਨ ਦਾ ਕ੍ਰੈਡਿਟ?",
  placeQuestion: "ਡਿਲੀਵਰੀ ਕਿੱਥੇ ਕਰਨੀ ਹੈ?",
  fields: {
    items: "ਪ੍ਰੋਡਕਟ", product: "ਪ੍ਰੋਡਕਟ", size: "ਸਾਈਜ਼", quantity: "ਮਾਤਰਾ", price: "ਰੇਟ",
    creditDays: "ਕ੍ਰੈਡਿਟ", freightPaidBy: "ਭਾੜਾ", deliveryDays: "ਡਿਲੀਵਰੀ ਦਾ ਸਮਾਂ", gst: "GST", paymentTerms: "ਪੇਮੈਂਟ", deliveryPlace: "ਡਿਲੀਵਰੀ ਦੀ ਥਾਂ",
  },
};

// Marathi: needs native-speaker review.
const mr: SetuLines = {
  greeting: "नमस्कार, मी सेतू. हा कॉल AI द्वारे अनुवादित होत आहे आणि डीलचे मुद्दे नोंदवले जातील. सुरू करूया?",
  didntCatch: "माफ करा, पुन्हा एकदा सांगाल का?",
  moveCloser: "फोन जवळ धरून बोला.",
  unitAmbiguity: "₹{p} — प्रति बॉक्स की प्रति किलो?",
  implausibleUnit: "तुम्ही {said} म्हणालात. {suggested} म्हणायचे होते का?",
  quantityUnit: "{quantity} — बॉक्स की किलो?",
  whichItem: "कोणते प्रॉडक्ट आणि कोणती साइज?",
  missingField: "{field} अजून ठरलेले नाही. काय ठेवूया?",
  pickProduct: "\"{said}\" कोणते प्रॉडक्ट आहे? स्क्रीनवर निवडा, किंवा प्रॉडक्ट आणि साइज सांगा.",
  conflict: "आधी {old} म्हणालात, आता {new}. कोणते फायनल?",
  whatToChange: "काय बदलायचे आहे?",
  readBackEnding: "पक्के?",
  confirmed: "धन्यवाद, डील पक्की झाली.",
  turnLimit: "डेमोची मर्यादा संपली. सॅम्पल डील वापरून पाहा.",
  floorNudge: "{offer} तुमच्या किमान किमतीपेक्षा ({floor}) कमी आहे ({product})",
  notInCatalogue: "{product} तुमच्या कॅटलॉगमध्ये नाही, त्यामुळे किमान किंमत तपासता येत नाही",

  readBack: "फायनल अटी: {items}. एकूण {subtotal}, {gst}. {credit}, {freight}, {delivery}. {ending}",
  readBackItem: "{product}, {quantity}, {price}",
  price: "{amount} {unit}",
  linePrice: "{label} {price}",
  lineQuantity: "{label}, {quantity}",
  offerAccepted: "{name} यांना मंजूर आहे: {item}.",
  days: "{days} दिवस",
  credit: "क्रेडिट {days} दिवस",
  delivery: "डिलिव्हरी {days} दिवसांत",
  freightYou: "भाडे तुमच्याकडून",
  freightBuyer: "भाडे खरेदीदाराकडून",
  freightSeller: "भाडे विक्रेत्याकडून",
  gstExtra: "GST {percent} वेगळा",
  gstIncluded: "GST {percent} समाविष्ट",
  and: " आणि ",
  sentenceEnd: ".",

  units: { box: "बॉक्स", kg: "किलो", packet: "पॅकेट", piece: "नग" },
  perUnit: { per_box: "प्रति बॉक्स", per_kg: "प्रति किलो", per_packet: "प्रति पॅकेट", per_piece: "प्रति नग" },
  // Phone calls (SPEC-phone-calls 14.5)
  paymentAdvance: "पेमेंट आगाऊ",
  paymentOnDelivery: "पेमेंट डिलिव्हरीवर",
  deliveryTo: "{delivery}, {place}",
  gstQuestion: "GST वेगळा की समाविष्ट?",
  paymentQuestion: "पेमेंट कधी? आगाऊ, डिलिव्हरीवर, की किती दिवसांचे क्रेडिट?",
  placeQuestion: "डिलिव्हरी कुठे करायची?",
  fields: {
    items: "प्रॉडक्ट", product: "प्रॉडक्ट", size: "साइज", quantity: "प्रमाण", price: "दर",
    creditDays: "क्रेडिट", freightPaidBy: "भाडे", deliveryDays: "डिलिव्हरीची वेळ", gst: "GST", paymentTerms: "पेमेंट", deliveryPlace: "डिलिव्हरीचे ठिकाण",
  },
};

// Kannada: needs native-speaker review.
const kn: SetuLines = {
  greeting: "ನಮಸ್ಕಾರ, ನಾನು ಸೇತು. ಈ ಕರೆಯನ್ನು AI ಮೂಲಕ ಅನುವಾದಿಸಲಾಗುತ್ತಿದೆ, ಡೀಲ್‌ನ ವಿವರಗಳನ್ನು ದಾಖಲಿಸಲಾಗುತ್ತದೆ. ಶುರು ಮಾಡೋಣವೇ?",
  didntCatch: "ಕ್ಷಮಿಸಿ, ಇನ್ನೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ?",
  moveCloser: "ಫೋನ್ ಹತ್ತಿರ ಹಿಡಿದು ಮಾತನಾಡಿ.",
  unitAmbiguity: "₹{p} — ಪ್ರತಿ ಬಾಕ್ಸ್‌ಗಾ ಅಥವಾ ಪ್ರತಿ ಕಿಲೋಗಾ?",
  implausibleUnit: "ನೀವು {said} ಎಂದಿರಿ. {suggested} ಎಂದು ಹೇಳಬೇಕಿತ್ತೇ?",
  quantityUnit: "{quantity} — ಬಾಕ್ಸ್ ಅಥವಾ ಕಿಲೋ?",
  whichItem: "ಯಾವ ಪ್ರಾಡಕ್ಟ್, ಯಾವ ಸೈಜ್?",
  missingField: "{field} ಇನ್ನೂ ನಿರ್ಧಾರವಾಗಿಲ್ಲ. ಏನು ಇಡೋಣ?",
  pickProduct: "\"{said}\" ಯಾವ ಪ್ರಾಡಕ್ಟ್? ಪರದೆಯ ಮೇಲೆ ಆರಿಸಿ, ಅಥವಾ ಪ್ರಾಡಕ್ಟ್ ಮತ್ತು ಸೈಜ್ ಹೇಳಿ.",
  conflict: "ಮೊದಲು {old} ಎಂದಿರಿ, ಈಗ {new}. ಯಾವುದು ಅಂತಿಮ?",
  whatToChange: "ಏನು ಬದಲಾಯಿಸಬೇಕು?",
  readBackEnding: "ಖಚಿತಪಡಿಸುತ್ತೀರಾ?",
  confirmed: "ಧನ್ಯವಾದಗಳು, ಡೀಲ್ ಖಚಿತವಾಯಿತು.",
  turnLimit: "ಡೆಮೊ ಮಿತಿ ಮುಗಿದಿದೆ. ಮಾದರಿ ಡೀಲ್ ಪ್ರಯತ್ನಿಸಿ.",
  floorNudge: "{offer} ನಿಮ್ಮ ಕನಿಷ್ಠ ಬೆಲೆ {floor} ಗಿಂತ ಕಡಿಮೆ ({product})",
  notInCatalogue: "{product} ನಿಮ್ಮ ಕ್ಯಾಟಲಾಗ್‌ನಲ್ಲಿ ಇಲ್ಲ, ಆದ್ದರಿಂದ ಕನಿಷ್ಠ ಬೆಲೆ ಪರಿಶೀಲಿಸಲಾಗದು",

  readBack: "ಅಂತಿಮ ಷರತ್ತುಗಳು: {items}. ಒಟ್ಟು {subtotal}, {gst}. {credit}, {freight}, {delivery}. {ending}",
  readBackItem: "{product}, {quantity}, {price}",
  price: "{unit} {amount}",
  linePrice: "{label} {price}",
  lineQuantity: "{label}, {quantity}",
  offerAccepted: "{name} ಒಪ್ಪಿದ್ದಾರೆ: {item}.",
  days: "{days} ದಿನ",
  credit: "ಕ್ರೆಡಿಟ್ {days} ದಿನ",
  delivery: "ಡೆಲಿವರಿ {days} ದಿನಗಳಲ್ಲಿ",
  freightYou: "ಸಾಗಣೆ ವೆಚ್ಚ ನಿಮ್ಮ ಕಡೆಯಿಂದ",
  freightBuyer: "ಸಾಗಣೆ ವೆಚ್ಚ ಖರೀದಿದಾರರ ಕಡೆಯಿಂದ",
  freightSeller: "ಸಾಗಣೆ ವೆಚ್ಚ ಮಾರಾಟಗಾರರ ಕಡೆಯಿಂದ",
  gstExtra: "GST {percent} ಪ್ರತ್ಯೇಕ",
  gstIncluded: "GST {percent} ಸೇರಿದೆ",
  and: " ಮತ್ತು ",
  sentenceEnd: ".",

  units: { box: "ಬಾಕ್ಸ್", kg: "ಕಿಲೋ", packet: "ಪ್ಯಾಕೆಟ್", piece: "ಪೀಸ್" },
  perUnit: { per_box: "ಪ್ರತಿ ಬಾಕ್ಸ್‌ಗೆ", per_kg: "ಪ್ರತಿ ಕಿಲೋಗೆ", per_packet: "ಪ್ರತಿ ಪ್ಯಾಕೆಟ್‌ಗೆ", per_piece: "ಪ್ರತಿ ಪೀಸ್‌ಗೆ" },
  // Phone calls (SPEC-phone-calls 14.5)
  paymentAdvance: "ಮುಂಗಡ ಪಾವತಿ",
  paymentOnDelivery: "ಡೆಲಿವರಿಯಲ್ಲಿ ಪಾವತಿ",
  deliveryTo: "{delivery}, {place}",
  gstQuestion: "GST ಬೇರೆ ಅಥವಾ ಸೇರಿದೆಯೇ?",
  paymentQuestion: "ಪಾವತಿ ಯಾವಾಗ? ಮುಂಗಡ, ಡೆಲಿವರಿಯಲ್ಲಿ, ಅಥವಾ ಎಷ್ಟು ದಿನಗಳ ಕ್ರೆಡಿಟ್?",
  placeQuestion: "ಡೆಲಿವರಿ ಎಲ್ಲಿ ಮಾಡಬೇಕು?",
  fields: {
    items: "ಪ್ರಾಡಕ್ಟ್", product: "ಪ್ರಾಡಕ್ಟ್", size: "ಸೈಜ್", quantity: "ಪ್ರಮಾಣ", price: "ದರ",
    creditDays: "ಕ್ರೆಡಿಟ್", freightPaidBy: "ಸಾಗಣೆ ವೆಚ್ಚ", deliveryDays: "ಡೆಲಿವರಿ ಸಮಯ", gst: "GST", paymentTerms: "ಪಾವತಿ", deliveryPlace: "ಡೆಲಿವರಿ ಸ್ಥಳ",
  },
};

export const SETU_LINES: Record<LanguageCode, SetuLines> = {
  "en-IN": en, "hi-IN": hi, "bn-IN": bn, "pa-IN": pa, "mr-IN": mr, "kn-IN": kn,
};

/** Fills every {placeholder}. A missing value is a bug, so it throws rather than being spoken. */
export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    if (!(name in values)) throw new Error(`Missing {${name}} for: ${template}`);
    return values[name];
  });
}
