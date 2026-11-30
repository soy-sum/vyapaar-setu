export const LANGUAGES = [
  { code: "en-IN", name: "English", native: "English", talk: "Hold to talk" },
  { code: "hi-IN", name: "Hindi", native: "हिन्दी", talk: "दबाकर बोलें" },
  { code: "bn-IN", name: "Bengali", native: "বাংলা", talk: "চেপে ধরে বলুন" },
  { code: "pa-IN", name: "Punjabi", native: "ਪੰਜਾਬੀ", talk: "ਦਬਾ ਕੇ ਬੋਲੋ" },
  { code: "mr-IN", name: "Marathi", native: "मराठी", talk: "दाबून बोला" },
  { code: "kn-IN", name: "Kannada", native: "ಕನ್ನಡ", talk: "ಒತ್ತಿ ಮಾತನಾಡಿ" },
] as const;

export type Language = (typeof LANGUAGES)[number];
export type LanguageCode = Language["code"];

export function isLanguageCode(value: unknown): value is LanguageCode {
  return LANGUAGES.some((language) => language.code === value);
}

export function getLanguage(code: LanguageCode): Language {
  return LANGUAGES.find((language) => language.code === code)!;
}
