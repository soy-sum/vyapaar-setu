import type { Extraction, Party } from "@/lib/deal/types";
import type { LanguageCode } from "@/lib/languages";

export interface SpeechToText {
  transcribe(input: { audio: Blob; language: LanguageCode }): Promise<{ text: string }>;
}

/** For a provider that only translates. Today one LLM call does this and the extraction. */
export interface Translator {
  translate(input: { text: string; from: LanguageCode; to: LanguageCode }): Promise<{ text: string }>;
}

export interface TextToSpeech {
  synthesize(input: { text: string; language: LanguageCode }): Promise<{ audioBase64: string; mimeType: string }>;
}

export interface ExtractInput {
  text: string;
  party: Party;
  from: LanguageCode;
  to: LanguageCode;
  /** What is on the deal card and what Setu last asked. Never contains floor prices. */
  context: string;
}

/** Understands one turn: the translation plus what it says about the deal (SPEC 5.2). */
export interface DealExtractor {
  extract(input: ExtractInput): Promise<Extraction>;
}
