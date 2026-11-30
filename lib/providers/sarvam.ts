import { NotImplementedError, type SpeechToText, type TextToSpeech, type Translator } from "./types";

// Sarvam's recommended transcription setup, from docs.sarvam.ai on 30 Nov 2026.
// saaras:v3 is legacy and Saarika is deprecated. Override with SARVAM_STT_MODEL if that changes.
// REST limit: 30 seconds per recording. WebM and Opus are accepted directly.
export const SARVAM_STT = {
  url: "https://api.sarvam.ai/speech-to-text",
  model: process.env.SARVAM_STT_MODEL?.trim() || "saaras:v4",
  mode: "transcribe",
} as const;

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
