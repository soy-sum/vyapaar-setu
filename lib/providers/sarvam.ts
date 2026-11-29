import { NotImplementedError, type SpeechToText, type TextToSpeech, type Translator } from "./types";

// Stub: the HTTP calls are added in the voice step.
export class SarvamProvider implements SpeechToText, Translator, TextToSpeech {
  constructor(private readonly apiKey: string) {}

  async transcribe(): Promise<{ text: string }> {
    throw new NotImplementedError("Sarvam speech-to-text");
  }

  async translate(): Promise<{ text: string }> {
    throw new NotImplementedError("Sarvam translation");
  }

  async synthesize(): Promise<{ audioBase64: string; mimeType: string }> {
    throw new NotImplementedError("Sarvam text-to-speech");
  }
}
