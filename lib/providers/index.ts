import { LlmProvider, type LlmConfig } from "./llm";
import { SarvamProvider } from "./sarvam";
import type { DealExtractor, SpeechToText, TextToSpeech, Translator } from "./types";

// The only place that picks a provider. To swap in another one (for example
// Wispr Flow for speech-to-text), implement the interface and change it here.
export function createSpeechToText(sarvamKey: string): SpeechToText {
  return new SarvamProvider(sarvamKey);
}

export function createTextToSpeech(sarvamKey: string): TextToSpeech {
  return new SarvamProvider(sarvamKey);
}

export function createTranslator(llm: LlmConfig): Translator {
  return new LlmProvider(llm);
}

export function createDealExtractor(llm: LlmConfig): DealExtractor {
  return new LlmProvider(llm);
}
