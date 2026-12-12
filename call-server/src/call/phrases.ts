// Fixed lines the agents say, in each of the six languages. They are turned into audio once
// per session (they carry names) and cached, so none of them waits for text-to-speech.
// Hindi, Bengali and English were written with care; Punjabi, Marathi and Kannada need a
// native speaker's review before the finale, like the app's own Setu lines.

import type { LanguageCode } from "@/lib/languages";

export type PhraseKey =
  | "callingBuyer" | "buyerAnswered" | "languageCheck" | "languageChoices" | "consent" | "returningConsent" | "waitTurn" | "consentDeclined" | "buyerDeclined"
  | "buyerJoined" | "buyerHello" | "filler" | "stillWorking" | "repeat" | "keypadHint" | "buyerNoAnswer" | "buyerBusy" | "lineDropped" | "goodbye";

export interface PhraseNames {
  seller: string;
  buyer: string;
  /** The other person, from the listener's side. */
  other: string;
  /** Keypad choices for the language question, already in the listener's language. */
  options?: string;
}

const PHRASES: Record<LanguageCode, Record<PhraseKey, string>> = {
  "hi-IN": {
    callingBuyer: "नमस्ते {seller} जी। हम {buyer} जी को कॉल लगा रहे हैं, कृपया लाइन पर बने रहिए।",
    buyerJoined: "{buyer} जी जुड़ गए हैं। अब आप बोलिए।",
    filler: "एक पल, बात पहुँचा रहे हैं।",
    stillWorking: "अभी अनुवाद हो रहा है, बस एक पल।",
    repeat: "माफ़ कीजिए, ठीक से सुनाई नहीं दिया। एक बार फिर बोलिए।",
    buyerNoAnswer: "{buyer} जी ने कॉल नहीं उठाया। बाद में फिर कोशिश करेंगे। धन्यवाद।",
    buyerBusy: "{buyer} जी की लाइन व्यस्त है। बाद में फिर कोशिश करेंगे। धन्यवाद।",
    lineDropped: "{other} जी की लाइन कट गई। कॉल यहीं ख़त्म करते हैं। धन्यवाद।",
    goodbye: "धन्यवाद। कोटेशन जल्द ही WhatsApp पर आ जाएगा। नमस्ते।",
    buyerHello: "धन्यवाद। {seller} जी लाइन पर हैं। अपनी बात पूरी करके थोड़ा रुकिए, सेतु उसे आगे पहुँचा देगा।",
    buyerAnswered: "{buyer} जी ने फ़ोन उठा लिया है। उनसे AI अनुवाद की सहमति ले रहे हैं, एक पल रुकिए।",
    languageCheck: "नमस्ते {buyer} जी। मैं सेतु हूँ, एक AI अनुवादक। {seller} जी आपसे बिज़नेस की बात करना चाहते हैं। क्या हम हिंदी में बात करें? हाँ या ना बोलिए, या {options}।",
    languageChoices: "कौन सी भाषा? भाषा का नाम बोलिए, या {options}।",
    consent: "यह कॉल AI अनुवाद की मदद से हो रही है, और डील की बातें नोट की जाएँगी। क्या आप सहमत हैं? हाँ या ना बोलिए, या 1 या 2 दबाइए।",
    waitTurn: "एक पल, {other} अभी सेतु को जवाब दे रहे हैं। आपकी बात उसके तुरंत बाद पहुँचा दी जाएगी।",
    returningConsent: "नमस्ते {buyer} जी, सेतु फिर से। {seller} जी आपसे बात करना चाहते हैं। यह कॉल AI अनुवाद से होगी, ठीक है? हाँ या ना बोलिए, या 1 या 2 दबाइए।",
    consentDeclined: "कोई बात नहीं। समय देने के लिए धन्यवाद। नमस्ते।",
    buyerDeclined: "{buyer} जी ने AI अनुवाद वाली कॉल से मना कर दिया। कॉल यहीं ख़त्म करते हैं। धन्यवाद।",
    keypadHint: "हाँ के लिए 1, ना के लिए 2 दबाइए।",
  },
  "bn-IN": {
    callingBuyer: "নমস্কার {seller}। আমরা {buyer}-কে কল করছি, একটু লাইনে থাকুন।",
    buyerJoined: "{buyer} যুক্ত হয়েছেন। এবার আপনি বলুন।",
    filler: "এক মুহূর্ত, কথাটা পৌঁছে দিচ্ছি।",
    stillWorking: "অনুবাদ হচ্ছে, আর এক মুহূর্ত।",
    repeat: "মাফ করবেন, ঠিক শুনতে পাইনি। আরেকবার বলুন।",
    buyerNoAnswer: "{buyer} ফোন ধরেননি। পরে আবার চেষ্টা করব। ধন্যবাদ।",
    buyerBusy: "{buyer}-এর লাইন ব্যস্ত। পরে আবার চেষ্টা করব। ধন্যবাদ।",
    lineDropped: "{other}-এর লাইন কেটে গেছে। কলটা এখানেই শেষ করছি। ধন্যবাদ।",
    goodbye: "ধন্যবাদ। কোটেশন শিগগিরই WhatsApp-এ চলে আসবে। নমস্কার।",
    buyerHello: "ধন্যবাদ। {seller} লাইনে আছেন। কথা শেষ করে একটু থামুন, সেতু সেটা পৌঁছে দেবে।",
    buyerAnswered: "{buyer} ফোন ধরেছেন। ওঁর কাছ থেকে AI অনুবাদের সম্মতি নিচ্ছি, একটু অপেক্ষা করুন।",
    languageCheck: "নমস্কার {buyer}। আমি সেতু, একজন AI অনুবাদক। {seller} আপনার সঙ্গে ব্যবসার কথা বলতে চান। আমরা কি বাংলায় কথা বলব? হ্যাঁ বা না বলুন, অথবা {options}।",
    languageChoices: "কোন ভাষায়? ভাষার নাম বলুন, অথবা {options}।",
    consent: "এই কলটি AI অনুবাদের সাহায্যে হচ্ছে, আর ডিলের কথাগুলো নোট করা হবে। আপনি কি রাজি? হ্যাঁ বা না বলুন, অথবা 1 বা 2 টিপুন।",
    waitTurn: "এক মুহূর্ত, {other} এখন সেতুকে উত্তর দিচ্ছেন। আপনার কথা তার পরেই পৌঁছে দেওয়া হবে।",
    returningConsent: "নমস্কার {buyer}, আবার সেতু বলছি। {seller} আপনার সঙ্গে কথা বলতে চান। কলটা AI অনুবাদে হবে, ঠিক আছে? হ্যাঁ বা না বলুন, অথবা 1 বা 2 টিপুন।",
    consentDeclined: "ঠিক আছে। সময় দেওয়ার জন্য ধন্যবাদ। নমস্কার।",
    buyerDeclined: "{buyer} AI অনুবাদের কলে রাজি হননি। কলটা এখানেই শেষ করছি। ধন্যবাদ।",
    keypadHint: "হ্যাঁ-র জন্য 1, না-র জন্য 2 টিপুন।",
  },
  "en-IN": {
    callingBuyer: "Hello {seller}. We are calling {buyer} now, please stay on the line.",
    buyerJoined: "{buyer} has joined. Please go ahead.",
    filler: "One moment, passing it on.",
    stillWorking: "Still translating, just a moment.",
    repeat: "Sorry, I didn't catch that. Please say it again.",
    buyerNoAnswer: "{buyer} did not answer. We will try again later. Thank you.",
    buyerBusy: "{buyer}'s line is busy. We will try again later. Thank you.",
    lineDropped: "{other}'s line has dropped. We will end the call here. Thank you.",
    goodbye: "Thank you. The quotation will reach you on WhatsApp shortly. Goodbye.",
    buyerHello: "Thank you. {seller} is on the line. Pause when you finish speaking, and Setu will pass it on.",
    buyerAnswered: "{buyer} has answered. We are asking for consent to AI translation, one moment.",
    languageCheck: "Hello {buyer}. I am Setu, an AI interpreter. {seller} would like to discuss business with you. Shall we speak in English? Say yes or no, or {options}.",
    languageChoices: "Which language? Say its name, or {options}.",
    consent: "This call is assisted by AI that translates, and the deal terms will be noted. Do you agree? Say yes or no, or press 1 or 2.",
    waitTurn: "One moment, {other} is answering Setu. Your words will be passed on right after.",
    returningConsent: "Hello {buyer}, it's Setu again. {seller} would like to talk with you. The call is translated by AI. Is that OK? Say yes or no, or press 1 or 2.",
    consentDeclined: "No problem. Thank you for your time. Goodbye.",
    buyerDeclined: "{buyer} declined a call with AI translation. We will end the call here. Thank you.",
    keypadHint: "Press 1 for yes, 2 for no.",
  },
  "mr-IN": {
    callingBuyer: "नमस्कार {seller} जी. आम्ही {buyer} जींना कॉल करत आहोत, कृपया लाइनवर थांबा.",
    buyerJoined: "{buyer} जी जोडले गेले आहेत. आता तुम्ही बोला.",
    filler: "एक क्षण, तुमचे बोलणे पोहोचवत आहोत.",
    stillWorking: "भाषांतर सुरू आहे, अजून एक क्षण.",
    repeat: "माफ करा, नीट ऐकू आले नाही. कृपया पुन्हा एकदा बोला.",
    buyerNoAnswer: "{buyer} जींनी कॉल उचलला नाही. नंतर पुन्हा प्रयत्न करू. धन्यवाद.",
    buyerBusy: "{buyer} जींची लाइन व्यस्त आहे. नंतर पुन्हा प्रयत्न करू. धन्यवाद.",
    lineDropped: "{other} जींची लाइन कट झाली. कॉल इथेच संपवत आहोत. धन्यवाद.",
    goodbye: "धन्यवाद. कोटेशन लवकरच WhatsApp वर येईल. नमस्कार.",
    buyerHello: "धन्यवाद. {seller} जी लाइनवर आहेत. बोलून झाल्यावर थोडे थांबा, सेतु ते पुढे पोहोचवेल.",
    buyerAnswered: "{buyer} जींनी फोन उचलला आहे. त्यांची AI भाषांतराची संमती घेत आहोत, एक क्षण थांबा.",
    languageCheck: "नमस्कार {buyer} जी. मी सेतु, एक AI अनुवादक. {seller} जींना तुमच्याशी व्यवसायाबद्दल बोलायचे आहे. आपण मराठीत बोलूया का? होय किंवा नाही म्हणा, किंवा {options}.",
    languageChoices: "कोणती भाषा? भाषेचे नाव सांगा, किंवा {options}.",
    consent: "हा कॉल AI भाषांतराच्या मदतीने होत आहे, आणि व्यवहाराच्या अटी नोंदवल्या जातील. तुम्ही सहमत आहात का? होय किंवा नाही म्हणा, किंवा 1 किंवा 2 दाबा.",
    waitTurn: "एक क्षण, {other} आता सेतुला उत्तर देत आहेत. तुमचे बोलणे त्यानंतर लगेच पोहोचवले जाईल.",
    returningConsent: "नमस्कार {buyer} जी, पुन्हा सेतु. {seller} जींना तुमच्याशी बोलायचे आहे. हा कॉल AI भाषांतराने होईल, चालेल का? होय किंवा नाही म्हणा, किंवा 1 किंवा 2 दाबा.",
    consentDeclined: "हरकत नाही. वेळ दिल्याबद्दल धन्यवाद. नमस्कार.",
    buyerDeclined: "{buyer} जींनी AI भाषांतराच्या कॉलला नकार दिला. कॉल इथेच संपवत आहोत. धन्यवाद.",
    keypadHint: "होय साठी 1, नाही साठी 2 दाबा.",
  },
  "pa-IN": {
    callingBuyer: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ {seller} ਜੀ। ਅਸੀਂ {buyer} ਜੀ ਨੂੰ ਕਾਲ ਕਰ ਰਹੇ ਹਾਂ, ਕਿਰਪਾ ਕਰਕੇ ਲਾਈਨ 'ਤੇ ਰਹੋ।",
    buyerJoined: "{buyer} ਜੀ ਜੁੜ ਗਏ ਹਨ। ਹੁਣ ਤੁਸੀਂ ਬੋਲੋ।",
    filler: "ਇੱਕ ਪਲ, ਗੱਲ ਪਹੁੰਚਾ ਰਹੇ ਹਾਂ।",
    stillWorking: "ਅਨੁਵਾਦ ਹੋ ਰਿਹਾ ਹੈ, ਬੱਸ ਇੱਕ ਪਲ।",
    repeat: "ਮਾਫ਼ ਕਰਨਾ, ਠੀਕ ਸੁਣਾਈ ਨਹੀਂ ਦਿੱਤਾ। ਇੱਕ ਵਾਰ ਫਿਰ ਬੋਲੋ।",
    buyerNoAnswer: "{buyer} ਜੀ ਨੇ ਕਾਲ ਨਹੀਂ ਚੁੱਕੀ। ਬਾਅਦ ਵਿੱਚ ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰਾਂਗੇ। ਧੰਨਵਾਦ।",
    buyerBusy: "{buyer} ਜੀ ਦੀ ਲਾਈਨ ਰੁੱਝੀ ਹੋਈ ਹੈ। ਬਾਅਦ ਵਿੱਚ ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰਾਂਗੇ। ਧੰਨਵਾਦ।",
    lineDropped: "{other} ਜੀ ਦੀ ਲਾਈਨ ਕੱਟ ਗਈ। ਕਾਲ ਇੱਥੇ ਹੀ ਖ਼ਤਮ ਕਰਦੇ ਹਾਂ। ਧੰਨਵਾਦ।",
    goodbye: "ਧੰਨਵਾਦ। ਕੋਟੇਸ਼ਨ ਜਲਦੀ ਹੀ WhatsApp 'ਤੇ ਆ ਜਾਵੇਗੀ। ਸਤ ਸ੍ਰੀ ਅਕਾਲ।",
    buyerHello: "ਧੰਨਵਾਦ। {seller} ਜੀ ਲਾਈਨ 'ਤੇ ਹਨ। ਗੱਲ ਪੂਰੀ ਕਰਕੇ ਥੋੜ੍ਹਾ ਰੁਕੋ, ਸੇਤੂ ਉਸਨੂੰ ਅੱਗੇ ਪਹੁੰਚਾ ਦੇਵੇਗਾ।",
    buyerAnswered: "{buyer} ਜੀ ਨੇ ਫ਼ੋਨ ਚੁੱਕ ਲਿਆ ਹੈ। ਉਹਨਾਂ ਤੋਂ AI ਅਨੁਵਾਦ ਦੀ ਸਹਿਮਤੀ ਲੈ ਰਹੇ ਹਾਂ, ਇੱਕ ਪਲ ਰੁਕੋ।",
    languageCheck: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ {buyer} ਜੀ। ਮੈਂ ਸੇਤੂ ਹਾਂ, ਇੱਕ AI ਅਨੁਵਾਦਕ। {seller} ਜੀ ਤੁਹਾਡੇ ਨਾਲ ਕਾਰੋਬਾਰ ਦੀ ਗੱਲ ਕਰਨਾ ਚਾਹੁੰਦੇ ਹਨ। ਕੀ ਅਸੀਂ ਪੰਜਾਬੀ ਵਿੱਚ ਗੱਲ ਕਰੀਏ? ਹਾਂ ਜਾਂ ਨਾ ਬੋਲੋ, ਜਾਂ {options}।",
    languageChoices: "ਕਿਹੜੀ ਭਾਸ਼ਾ? ਭਾਸ਼ਾ ਦਾ ਨਾਂ ਬੋਲੋ, ਜਾਂ {options}।",
    consent: "ਇਹ ਕਾਲ AI ਅਨੁਵਾਦ ਦੀ ਮਦਦ ਨਾਲ ਹੋ ਰਹੀ ਹੈ, ਅਤੇ ਡੀਲ ਦੀਆਂ ਸ਼ਰਤਾਂ ਨੋਟ ਕੀਤੀਆਂ ਜਾਣਗੀਆਂ। ਕੀ ਤੁਸੀਂ ਸਹਿਮਤ ਹੋ? ਹਾਂ ਜਾਂ ਨਾ ਬੋਲੋ, ਜਾਂ 1 ਜਾਂ 2 ਦਬਾਓ।",
    waitTurn: "ਇੱਕ ਪਲ, {other} ਹੁਣ ਸੇਤੂ ਨੂੰ ਜਵਾਬ ਦੇ ਰਹੇ ਹਨ। ਤੁਹਾਡੀ ਗੱਲ ਉਸ ਤੋਂ ਤੁਰੰਤ ਬਾਅਦ ਪਹੁੰਚਾ ਦਿੱਤੀ ਜਾਵੇਗੀ।",
    returningConsent: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ {buyer} ਜੀ, ਫਿਰ ਤੋਂ ਸੇਤੂ। {seller} ਜੀ ਤੁਹਾਡੇ ਨਾਲ ਗੱਲ ਕਰਨਾ ਚਾਹੁੰਦੇ ਹਨ। ਇਹ ਕਾਲ AI ਅਨੁਵਾਦ ਨਾਲ ਹੋਵੇਗੀ, ਠੀਕ ਹੈ? ਹਾਂ ਜਾਂ ਨਾ ਬੋਲੋ, ਜਾਂ 1 ਜਾਂ 2 ਦਬਾਓ।",
    consentDeclined: "ਕੋਈ ਗੱਲ ਨਹੀਂ। ਸਮਾਂ ਦੇਣ ਲਈ ਧੰਨਵਾਦ। ਸਤ ਸ੍ਰੀ ਅਕਾਲ।",
    buyerDeclined: "{buyer} ਜੀ ਨੇ AI ਅਨੁਵਾਦ ਵਾਲੀ ਕਾਲ ਤੋਂ ਮਨ੍ਹਾ ਕਰ ਦਿੱਤਾ। ਕਾਲ ਇੱਥੇ ਹੀ ਖ਼ਤਮ ਕਰਦੇ ਹਾਂ। ਧੰਨਵਾਦ।",
    keypadHint: "ਹਾਂ ਲਈ 1, ਨਾ ਲਈ 2 ਦਬਾਓ।",
  },
  "kn-IN": {
    callingBuyer: "ನಮಸ್ಕಾರ {seller} ಅವರೇ. ನಾವು {buyer} ಅವರಿಗೆ ಕರೆ ಮಾಡುತ್ತಿದ್ದೇವೆ, ದಯವಿಟ್ಟು ಲೈನ್‌ನಲ್ಲಿರಿ.",
    buyerJoined: "{buyer} ಅವರು ಸೇರಿದ್ದಾರೆ. ಈಗ ನೀವು ಮಾತನಾಡಿ.",
    filler: "ಒಂದು ಕ್ಷಣ, ನಿಮ್ಮ ಮಾತನ್ನು ತಲುಪಿಸುತ್ತಿದ್ದೇವೆ.",
    stillWorking: "ಅನುವಾದ ನಡೆಯುತ್ತಿದೆ, ಇನ್ನೊಂದು ಕ್ಷಣ.",
    repeat: "ಕ್ಷಮಿಸಿ, ಸರಿಯಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೊಮ್ಮೆ ಹೇಳಿ.",
    buyerNoAnswer: "{buyer} ಅವರು ಕರೆ ಸ್ವೀಕರಿಸಲಿಲ್ಲ. ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸುತ್ತೇವೆ. ಧನ್ಯವಾದಗಳು.",
    buyerBusy: "{buyer} ಅವರ ಲೈನ್ ಬ್ಯುಸಿ ಇದೆ. ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸುತ್ತೇವೆ. ಧನ್ಯವಾದಗಳು.",
    lineDropped: "{other} ಅವರ ಲೈನ್ ಕಡಿತಗೊಂಡಿದೆ. ಕರೆಯನ್ನು ಇಲ್ಲಿಗೆ ಮುಗಿಸುತ್ತಿದ್ದೇವೆ. ಧನ್ಯವಾದಗಳು.",
    goodbye: "ಧನ್ಯವಾದಗಳು. ಕೊಟೇಶನ್ ಶೀಘ್ರದಲ್ಲೇ WhatsApp ನಲ್ಲಿ ಬರುತ್ತದೆ. ನಮಸ್ಕಾರ.",
    buyerHello: "ಧನ್ಯವಾದಗಳು. {seller} ಅವರು ಲೈನ್‌ನಲ್ಲಿದ್ದಾರೆ. ಮಾತು ಮುಗಿಸಿದ ಮೇಲೆ ಸ್ವಲ್ಪ ನಿಲ್ಲಿಸಿ, ಸೇತು ಅದನ್ನು ತಲುಪಿಸುತ್ತದೆ.",
    buyerAnswered: "{buyer} ಅವರು ಕರೆ ಸ್ವೀಕರಿಸಿದ್ದಾರೆ. ಅವರಿಂದ AI ಅನುವಾದಕ್ಕೆ ಒಪ್ಪಿಗೆ ಪಡೆಯುತ್ತಿದ್ದೇವೆ, ಒಂದು ಕ್ಷಣ.",
    languageCheck: "ನಮಸ್ಕಾರ {buyer} ಅವರೇ. ನಾನು ಸೇತು, ಒಬ್ಬ AI ಅನುವಾದಕ. {seller} ಅವರು ನಿಮ್ಮೊಂದಿಗೆ ವ್ಯಾಪಾರದ ಬಗ್ಗೆ ಮಾತನಾಡಲು ಬಯಸುತ್ತಾರೆ. ನಾವು ಕನ್ನಡದಲ್ಲಿ ಮಾತನಾಡೋಣವೇ? ಹೌದು ಅಥವಾ ಇಲ್ಲ ಎನ್ನಿ, ಅಥವಾ {options}.",
    languageChoices: "ಯಾವ ಭಾಷೆ? ಭಾಷೆಯ ಹೆಸರು ಹೇಳಿ, ಅಥವಾ {options}.",
    consent: "ಈ ಕರೆ AI ಅನುವಾದದ ಸಹಾಯದಿಂದ ನಡೆಯುತ್ತಿದೆ, ಮತ್ತು ವ್ಯವಹಾರದ ಷರತ್ತುಗಳನ್ನು ದಾಖಲಿಸಲಾಗುತ್ತದೆ. ನೀವು ಒಪ್ಪುತ್ತೀರಾ? ಹೌದು ಅಥವಾ ಇಲ್ಲ ಎನ್ನಿ, ಅಥವಾ 1 ಅಥವಾ 2 ಒತ್ತಿ.",
    waitTurn: "ಒಂದು ಕ್ಷಣ, {other} ಈಗ ಸೇತುವಿಗೆ ಉತ್ತರಿಸುತ್ತಿದ್ದಾರೆ. ನಿಮ್ಮ ಮಾತನ್ನು ಅದರ ನಂತರ ತಕ್ಷಣ ತಲುಪಿಸಲಾಗುತ್ತದೆ.",
    returningConsent: "ನಮಸ್ಕಾರ {buyer} ಅವರೇ, ಮತ್ತೆ ಸೇತು. {seller} ಅವರು ನಿಮ್ಮೊಂದಿಗೆ ಮಾತನಾಡಲು ಬಯಸುತ್ತಾರೆ. ಈ ಕರೆ AI ಅನುವಾದದಲ್ಲಿ ನಡೆಯುತ್ತದೆ, ಸರಿಯೇ? ಹೌದು ಅಥವಾ ಇಲ್ಲ ಎನ್ನಿ, ಅಥವಾ 1 ಅಥವಾ 2 ಒತ್ತಿ.",
    consentDeclined: "ಪರವಾಗಿಲ್ಲ. ಸಮಯ ನೀಡಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ನಮಸ್ಕಾರ.",
    buyerDeclined: "{buyer} ಅವರು AI ಅನುವಾದದ ಕರೆಯನ್ನು ನಿರಾಕರಿಸಿದರು. ಕರೆಯನ್ನು ಇಲ್ಲಿಗೆ ಮುಗಿಸುತ್ತಿದ್ದೇವೆ. ಧನ್ಯವಾದಗಳು.",
    keypadHint: "ಹೌದು ಎಂದರೆ 1, ಇಲ್ಲ ಎಂದರೆ 2 ಒತ್ತಿ.",
  },
};

export const PHRASE_KEYS = Object.keys(PHRASES["en-IN"]) as PhraseKey[];

export function phraseText(key: PhraseKey, language: LanguageCode, names: PhraseNames): string {
  return PHRASES[language][key].replace(/\{(seller|buyer|other|options)\}/g, (_, name: keyof PhraseNames) => names[name] ?? "");
}

/** Language names in each listener's language, for the language question. */
const LANGUAGE_NAMES: Record<LanguageCode, Record<LanguageCode, string>> = {
  "hi-IN": { "hi-IN": "हिंदी", "bn-IN": "बांग्ला", "en-IN": "इंग्लिश", "mr-IN": "मराठी", "pa-IN": "पंजाबी", "kn-IN": "कन्नड़" },
  "bn-IN": { "hi-IN": "হিন্দি", "bn-IN": "বাংলা", "en-IN": "ইংরেজি", "mr-IN": "মারাঠি", "pa-IN": "পাঞ্জাবি", "kn-IN": "কন্নড়" },
  "en-IN": { "hi-IN": "Hindi", "bn-IN": "Bengali", "en-IN": "English", "mr-IN": "Marathi", "pa-IN": "Punjabi", "kn-IN": "Kannada" },
  "mr-IN": { "hi-IN": "हिंदी", "bn-IN": "बंगाली", "en-IN": "इंग्रजी", "mr-IN": "मराठी", "pa-IN": "पंजाबी", "kn-IN": "कन्नड" },
  "pa-IN": { "hi-IN": "ਹਿੰਦੀ", "bn-IN": "ਬੰਗਾਲੀ", "en-IN": "ਅੰਗਰੇਜ਼ੀ", "mr-IN": "ਮਰਾਠੀ", "pa-IN": "ਪੰਜਾਬੀ", "kn-IN": "ਕੰਨੜ" },
  "kn-IN": { "hi-IN": "ಹಿಂದಿ", "bn-IN": "ಬಂಗಾಳಿ", "en-IN": "ಇಂಗ್ಲಿಷ್", "mr-IN": "ಮರಾಠಿ", "pa-IN": "ಪಂಜಾಬಿ", "kn-IN": "ಕನ್ನಡ" },
};
const OPTION: Record<LanguageCode, string> = {
  "hi-IN": "{name} के लिए {digit}",
  "bn-IN": "{name}-র জন্য {digit}",
  "en-IN": "{digit} for {name}",
  "mr-IN": "{name} साठी {digit}",
  "pa-IN": "{name} ਲਈ {digit}",
  "kn-IN": "{name}ಗೆ {digit}",
};
const PRESS: Record<LanguageCode, string> = {
  "hi-IN": "{list} दबाइए",
  "bn-IN": "{list} টিপুন",
  "en-IN": "press {list}",
  "mr-IN": "{list} दाबा",
  "pa-IN": "{list} ਦਬਾਓ",
  "kn-IN": "{list} ಒತ್ತಿ",
};

/** "बांग्ला के लिए 1, हिंदी के लिए 2, इंग्लिश के लिए 3 दबाइए" */
export function optionsText(listener: LanguageCode, choices: LanguageCode[]): string {
  const list = choices.map((code, i) => OPTION[listener].replace("{name}", LANGUAGE_NAMES[listener][code]).replace("{digit}", String(i + 1)));
  return PRESS[listener].replace("{list}", list.join(", "));
}

/** Which phrases each side can hear, so a session prepares only those. */
export const PHRASES_FOR = {
  seller: ["callingBuyer", "buyerAnswered", "buyerJoined", "buyerDeclined", "filler", "stillWorking", "repeat", "keypadHint", "buyerNoAnswer", "buyerBusy", "lineDropped", "goodbye", "waitTurn"],
  buyer: ["languageCheck", "languageChoices", "consent", "returningConsent", "consentDeclined", "buyerHello", "filler", "stillWorking", "repeat", "keypadHint", "lineDropped", "goodbye", "waitTurn"],
} as const satisfies Record<"seller" | "buyer", readonly PhraseKey[]>;
