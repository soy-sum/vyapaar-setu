export const LANGUAGES = [
  { code: "hi-IN", name: "Hindi", native: "हिन्दी", talk: "दबाकर बोलें" },
  { code: "ta-IN", name: "Tamil", native: "தமிழ்", talk: "அழுத்திப் பேசவும்" },
  { code: "te-IN", name: "Telugu", native: "తెలుగు", talk: "నొక్కి మాట్లాడండి" },
  { code: "kn-IN", name: "Kannada", native: "ಕನ್ನಡ", talk: "ಒತ್ತಿ ಮಾತನಾಡಿ" },
  { code: "ml-IN", name: "Malayalam", native: "മലയാളം", talk: "അമർത്തി സംസാരിക്കുക" },
  { code: "bn-IN", name: "Bengali", native: "বাংলা", talk: "চেপে ধরে বলুন" },
  { code: "mr-IN", name: "Marathi", native: "मराठी", talk: "दाबून बोला" },
  { code: "gu-IN", name: "Gujarati", native: "ગુજરાતી", talk: "દબાવીને બોલો" },
  { code: "pa-IN", name: "Punjabi", native: "ਪੰਜਾਬੀ", talk: "ਦਬਾ ਕੇ ਬੋਲੋ" },
  { code: "od-IN", name: "Odia", native: "ଓଡ଼ିଆ", talk: "ଦବାଇ କୁହନ୍ତୁ" },
  { code: "en-IN", name: "English", native: "English", talk: "Hold to talk" },
] as const;

export type Language = (typeof LANGUAGES)[number];
export type LanguageCode = Language["code"];

export function isLanguageCode(value: unknown): value is LanguageCode {
  return LANGUAGES.some((language) => language.code === value);
}

export function getLanguage(code: LanguageCode): Language {
  return LANGUAGES.find((language) => language.code === code)!;
}

/** "od-IN" is the speech API's code; browsers expect the ISO code "or-IN". */
export function htmlLang(code: LanguageCode): string {
  return code === "od-IN" ? "or-IN" : code;
}
