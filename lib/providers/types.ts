import type { LanguageCode } from "@/lib/languages";
import type { DealCard, DealUpdate, Party } from "@/lib/deal/types";

export interface SpeechToText {
  transcribe(input: { audio: Blob; language: LanguageCode }): Promise<{ text: string }>;
}

export interface Translator {
  translate(input: { text: string; from: LanguageCode; to: LanguageCode }): Promise<{ text: string }>;
}

export interface TextToSpeech {
  synthesize(input: { text: string; language: LanguageCode }): Promise<{ audioBase64: string; mimeType: string }>;
}

export interface DealExtractor {
  extract(input: {
    text: string;
    language: LanguageCode;
    party: Party;
    deal: DealCard;
  }): Promise<{ update: DealUpdate }>;
}

export class NotImplementedError extends Error {}
