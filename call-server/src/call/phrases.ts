// Fixed lines the agents say, in each of the six languages. They are turned into audio once
// per session (they carry names) and cached, so none of them waits for text-to-speech.
// Hindi, Bengali and English were written with care; Punjabi, Marathi and Kannada need a
// native speaker's review before the finale, like the app's own Setu lines.

import type { LanguageCode } from "@/lib/languages";

export type PhraseKey = "callingBuyer" | "buyerJoined" | "buyerHello" | "filler" | "repeat" | "buyerNoAnswer" | "buyerBusy" | "lineDropped" | "goodbye";

export interface PhraseNames {
  seller: string;
  buyer: string;
  /** The other person, from the listener's side. */
  other: string;
}

const PHRASES: Record<LanguageCode, Record<PhraseKey, string>> = {
  "hi-IN": {
    callingBuyer: "नमस्ते {seller} जी। हम {buyer} जी को कॉल लगा रहे हैं, कृपया लाइन पर बने रहिए।",
    buyerJoined: "{buyer} जी जुड़ गए हैं। अब आप बोलिए।",
    buyerHello: "नमस्ते {buyer} जी। {seller} जी लाइन पर हैं। सेतु आप दोनों की बात अनुवाद करके पहुँचाएगा। हर बार बात पूरी करके थोड़ा रुकिए।",
    filler: "एक पल, बात पहुँचा रहे हैं।",
    repeat: "माफ़ कीजिए, ठीक से सुनाई नहीं दिया। एक बार फिर बोलिए।",
    buyerNoAnswer: "{buyer} जी ने कॉल नहीं उठाया। बाद में फिर कोशिश करेंगे। धन्यवाद।",
    buyerBusy: "{buyer} जी की लाइन व्यस्त है। बाद में फिर कोशिश करेंगे। धन्यवाद।",
    lineDropped: "{other} जी की लाइन कट गई। कॉल यहीं ख़त्म करते हैं। धन्यवाद।",
    goodbye: "धन्यवाद। कोटेशन जल्द ही WhatsApp पर आ जाएगा। नमस्ते।",
  },
  "bn-IN": {
    callingBuyer: "নমস্কার {seller}। আমরা {buyer}-কে কল করছি, একটু লাইনে থাকুন।",
    buyerJoined: "{buyer} যুক্ত হয়েছেন। এবার আপনি বলুন।",
    buyerHello: "নমস্কার {buyer}। {seller} লাইনে আছেন। সেতু আপনাদের দুজনের কথা অনুবাদ করে পৌঁছে দেবে। প্রতিবার কথা শেষ করে একটু থামুন।",
    filler: "এক মুহূর্ত, কথাটা পৌঁছে দিচ্ছি।",
    repeat: "মাফ করবেন, ঠিক শুনতে পাইনি। আরেকবার বলুন।",
    buyerNoAnswer: "{buyer} ফোন ধরেননি। পরে আবার চেষ্টা করব। ধন্যবাদ।",
    buyerBusy: "{buyer}-এর লাইন ব্যস্ত। পরে আবার চেষ্টা করব। ধন্যবাদ।",
    lineDropped: "{other}-এর লাইন কেটে গেছে। কলটা এখানেই শেষ করছি। ধন্যবাদ।",
    goodbye: "ধন্যবাদ। কোটেশন শিগগিরই WhatsApp-এ চলে আসবে। নমস্কার।",
  },
  "en-IN": {
    callingBuyer: "Hello {seller}. We are calling {buyer} now, please stay on the line.",
    buyerJoined: "{buyer} has joined. Please go ahead.",
    buyerHello: "Hello {buyer}. {seller} is on the line. Setu will translate between you. Please pause after you finish speaking.",
    filler: "One moment, passing it on.",
    repeat: "Sorry, I didn't catch that. Please say it again.",
    buyerNoAnswer: "{buyer} did not answer. We will try again later. Thank you.",
    buyerBusy: "{buyer}'s line is busy. We will try again later. Thank you.",
    lineDropped: "{other}'s line has dropped. We will end the call here. Thank you.",
    goodbye: "Thank you. The quotation will reach you on WhatsApp shortly. Goodbye.",
  },
  "mr-IN": {
    callingBuyer: "नमस्कार {seller} जी. आम्ही {buyer} जींना कॉल करत आहोत, कृपया लाइनवर थांबा.",
    buyerJoined: "{buyer} जी जोडले गेले आहेत. आता तुम्ही बोला.",
    buyerHello: "नमस्कार {buyer} जी. {seller} जी लाइनवर आहेत. सेतु तुम्हा दोघांचे बोलणे भाषांतर करून पोहोचवेल. प्रत्येक वेळी बोलून झाल्यावर थोडे थांबा.",
    filler: "एक क्षण, तुमचे बोलणे पोहोचवत आहोत.",
    repeat: "माफ करा, नीट ऐकू आले नाही. कृपया पुन्हा एकदा बोला.",
    buyerNoAnswer: "{buyer} जींनी कॉल उचलला नाही. नंतर पुन्हा प्रयत्न करू. धन्यवाद.",
    buyerBusy: "{buyer} जींची लाइन व्यस्त आहे. नंतर पुन्हा प्रयत्न करू. धन्यवाद.",
    lineDropped: "{other} जींची लाइन कट झाली. कॉल इथेच संपवत आहोत. धन्यवाद.",
    goodbye: "धन्यवाद. कोटेशन लवकरच WhatsApp वर येईल. नमस्कार.",
  },
  "pa-IN": {
    callingBuyer: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ {seller} ਜੀ। ਅਸੀਂ {buyer} ਜੀ ਨੂੰ ਕਾਲ ਕਰ ਰਹੇ ਹਾਂ, ਕਿਰਪਾ ਕਰਕੇ ਲਾਈਨ 'ਤੇ ਰਹੋ।",
    buyerJoined: "{buyer} ਜੀ ਜੁੜ ਗਏ ਹਨ। ਹੁਣ ਤੁਸੀਂ ਬੋਲੋ।",
    buyerHello: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ {buyer} ਜੀ। {seller} ਜੀ ਲਾਈਨ 'ਤੇ ਹਨ। ਸੇਤੂ ਤੁਹਾਡੀ ਦੋਵਾਂ ਦੀ ਗੱਲ ਅਨੁਵਾਦ ਕਰਕੇ ਪਹੁੰਚਾਏਗਾ। ਹਰ ਵਾਰ ਗੱਲ ਪੂਰੀ ਕਰਕੇ ਥੋੜ੍ਹਾ ਰੁਕੋ।",
    filler: "ਇੱਕ ਪਲ, ਗੱਲ ਪਹੁੰਚਾ ਰਹੇ ਹਾਂ।",
    repeat: "ਮਾਫ਼ ਕਰਨਾ, ਠੀਕ ਸੁਣਾਈ ਨਹੀਂ ਦਿੱਤਾ। ਇੱਕ ਵਾਰ ਫਿਰ ਬੋਲੋ।",
    buyerNoAnswer: "{buyer} ਜੀ ਨੇ ਕਾਲ ਨਹੀਂ ਚੁੱਕੀ। ਬਾਅਦ ਵਿੱਚ ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰਾਂਗੇ। ਧੰਨਵਾਦ।",
    buyerBusy: "{buyer} ਜੀ ਦੀ ਲਾਈਨ ਰੁੱਝੀ ਹੋਈ ਹੈ। ਬਾਅਦ ਵਿੱਚ ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰਾਂਗੇ। ਧੰਨਵਾਦ।",
    lineDropped: "{other} ਜੀ ਦੀ ਲਾਈਨ ਕੱਟ ਗਈ। ਕਾਲ ਇੱਥੇ ਹੀ ਖ਼ਤਮ ਕਰਦੇ ਹਾਂ। ਧੰਨਵਾਦ।",
    goodbye: "ਧੰਨਵਾਦ। ਕੋਟੇਸ਼ਨ ਜਲਦੀ ਹੀ WhatsApp 'ਤੇ ਆ ਜਾਵੇਗੀ। ਸਤ ਸ੍ਰੀ ਅਕਾਲ।",
  },
  "kn-IN": {
    callingBuyer: "ನಮಸ್ಕಾರ {seller} ಅವರೇ. ನಾವು {buyer} ಅವರಿಗೆ ಕರೆ ಮಾಡುತ್ತಿದ್ದೇವೆ, ದಯವಿಟ್ಟು ಲೈನ್‌ನಲ್ಲಿರಿ.",
    buyerJoined: "{buyer} ಅವರು ಸೇರಿದ್ದಾರೆ. ಈಗ ನೀವು ಮಾತನಾಡಿ.",
    buyerHello: "ನಮಸ್ಕಾರ {buyer} ಅವರೇ. {seller} ಅವರು ಲೈನ್‌ನಲ್ಲಿದ್ದಾರೆ. ಸೇತು ನಿಮ್ಮಿಬ್ಬರ ಮಾತನ್ನು ಅನುವಾದಿಸಿ ತಲುಪಿಸುತ್ತದೆ. ಪ್ರತಿ ಬಾರಿ ಮಾತು ಮುಗಿಸಿದ ಮೇಲೆ ಸ್ವಲ್ಪ ನಿಲ್ಲಿಸಿ.",
    filler: "ಒಂದು ಕ್ಷಣ, ನಿಮ್ಮ ಮಾತನ್ನು ತಲುಪಿಸುತ್ತಿದ್ದೇವೆ.",
    repeat: "ಕ್ಷಮಿಸಿ, ಸರಿಯಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೊಮ್ಮೆ ಹೇಳಿ.",
    buyerNoAnswer: "{buyer} ಅವರು ಕರೆ ಸ್ವೀಕರಿಸಲಿಲ್ಲ. ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸುತ್ತೇವೆ. ಧನ್ಯವಾದಗಳು.",
    buyerBusy: "{buyer} ಅವರ ಲೈನ್ ಬ್ಯುಸಿ ಇದೆ. ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸುತ್ತೇವೆ. ಧನ್ಯವಾದಗಳು.",
    lineDropped: "{other} ಅವರ ಲೈನ್ ಕಡಿತಗೊಂಡಿದೆ. ಕರೆಯನ್ನು ಇಲ್ಲಿಗೆ ಮುಗಿಸುತ್ತಿದ್ದೇವೆ. ಧನ್ಯವಾದಗಳು.",
    goodbye: "ಧನ್ಯವಾದಗಳು. ಕೊಟೇಶನ್ ಶೀಘ್ರದಲ್ಲೇ WhatsApp ನಲ್ಲಿ ಬರುತ್ತದೆ. ನಮಸ್ಕಾರ.",
  },
};

export const PHRASE_KEYS = Object.keys(PHRASES["en-IN"]) as PhraseKey[];

export function phraseText(key: PhraseKey, language: LanguageCode, names: PhraseNames): string {
  return PHRASES[language][key].replace(/\{(seller|buyer|other)\}/g, (_, name: keyof PhraseNames) => names[name]);
}

/** Which phrases each side can hear, so a session prepares only those. */
export const PHRASES_FOR = {
  seller: ["callingBuyer", "buyerJoined", "filler", "repeat", "buyerNoAnswer", "buyerBusy", "lineDropped", "goodbye"],
  buyer: ["buyerHello", "filler", "repeat", "lineDropped", "goodbye"],
} as const satisfies Record<"seller" | "buyer", readonly PhraseKey[]>;
