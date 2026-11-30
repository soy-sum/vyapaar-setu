import type { LanguageCode } from "@/lib/languages";
import { FormData } from "undici";
import { postWithFallback, ProviderError } from "./http";
import type { SpeechToText, TextToSpeech } from "./types";

const BASE = "https://api.sarvam.ai";
const setting = (name: string, fallback: string) => process.env[name]?.trim() || fallback;

// From docs.sarvam.ai on 30 Nov 2026. Speech-to-text: saaras:v4 with mode "transcribe" is
// recommended, v3 is legacy, Saarika is deprecated; 30 seconds per recording; WebM is accepted.
// Text-to-speech: bulbul:v3 covers all six of our languages, up to 2,500 characters.
const sttModel = () => setting("SARVAM_STT_MODEL", "saaras:v4");
const ttsModel = () => setting("SARVAM_TTS_MODEL", "bulbul:v3");

/** Words the recogniser should expect (saaras:v4 only). */
const KEYTERMS = ["E6013", "E7018", "6013", "7018", "2.5 mm", "3.15 mm", "box", "kg", "credit", "freight", "GST", "MOQ"];

const EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm", "audio/mp4": "m4a", "audio/ogg": "ogg", "audio/wav": "wav", "audio/mpeg": "mp3",
};

function mimeFromBase64(audio: string): string {
  if (audio.startsWith("UklGR")) return "audio/wav"; // "RIFF"
  if (audio.startsWith("T2dnUw")) return "audio/ogg"; // "OggS"
  return "audio/mpeg";
}

export class SarvamProvider implements SpeechToText, TextToSpeech {
  constructor(private readonly apiKey: string) {}

  private headers() {
    return { "api-subscription-key": this.apiKey };
  }

  async transcribe({ audio, language }: { audio: Blob; language: LanguageCode }): Promise<{ text: string }> {
    const type = audio.type.split(";")[0] || "audio/webm";
    const form = (keyterms: boolean) => {
      const data = new FormData();
      data.set("file", new Blob([audio], { type }), `turn.${EXTENSIONS[type] ?? "webm"}`);
      data.set("model", sttModel());
      data.set("mode", "transcribe");
      data.set("language_code", language);
      if (keyterms) data.set("keyterms", JSON.stringify(KEYTERMS));
      return data;
    };
    const result = await postWithFallback(`stt:${sttModel()}`, `${BASE}/speech-to-text`, this.headers(), [form(true), form(false)]);
    const transcript = (result as { transcript?: unknown } | null)?.transcript;
    if (typeof transcript !== "string") throw new ProviderError("BAD_RESPONSE");
    return { text: transcript.trim() };
  }

  async synthesize({ text, language }: { text: string; language: LanguageCode }) {
    const speaker = process.env.SARVAM_TTS_SPEAKER?.trim();
    const body = { text, model: ttsModel(), output_audio_codec: "mp3", ...(speaker ? { speaker } : {}) };
    const result = await postWithFallback(`tts:${ttsModel()}`, `${BASE}/text-to-speech`, this.headers(), [
      { ...body, language_code: language },
      // The older name for the same field, still shown on some documentation pages.
      { ...body, target_language_code: language },
    ]);
    const audio = (result as { audios?: unknown[] } | null)?.audios?.[0];
    if (typeof audio !== "string" || audio === "") throw new ProviderError("BAD_RESPONSE");
    return { audioBase64: audio, mimeType: mimeFromBase64(audio) };
  }
}
