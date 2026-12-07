// Sarvam realtime speech-to-text over one WebSocket per call leg.
// docs.sarvam.ai/api-reference/speech-to-text/transcribe/realtime/ws (read 7 Dec 2026):
// wss://api.sarvam.ai/speech-to-text-realtime/ws, model saaras:v4, mode transcribe,
// sample_rate 8000 with encoding linear16, audio sent as {"event":"audio_input","audio":base64}.

import WebSocket from "ws";
import type { Log } from "../log.js";

export const SARVAM_LANGUAGE: Record<string, string> = { en: "en-IN", hi: "hi-IN", bn: "bn-IN", pa: "pa-IN", mr: "mr-IN", kn: "kn-IN" };

export interface SttEvents {
  onSpeechStart?: () => void;
  onSpeechEnd?: () => void;
  onFinal: (text: string) => void;
  onError?: (code: string, fatal: boolean) => void;
}

export function sttUrl(language: string, silenceMs = 600): string {
  const params = new URLSearchParams({
    language_code: SARVAM_LANGUAGE[language] ?? language,
    model: process.env.SARVAM_STT_MODEL?.trim() || "saaras:v4",
    mode: "transcribe",
    sample_rate: "8000",
    encoding: "linear16",
    endpointing: "vad",
    silence_duration_ms: String(silenceMs),
  });
  return `wss://api.sarvam.ai/speech-to-text-realtime/ws?${params}`;
}

export class SarvamStt {
  private socket?: WebSocket;
  private queue: string[] = [];
  private ping?: NodeJS.Timeout;
  private closed = false;

  constructor(private readonly apiKey: string, private readonly language: string, private readonly events: SttEvents, private readonly log: Log) {}

  open(): void {
    const socket = new WebSocket(sttUrl(this.language), { headers: { "API-Subscription-Key": this.apiKey } });
    this.socket = socket;
    socket.on("open", () => {
      for (const message of this.queue) socket.send(message);
      this.queue = [];
      this.ping = setInterval(() => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify({ event: "ping" })), 20_000);
    });
    socket.on("message", (data) => this.handle(data.toString()));
    socket.on("unexpected-response", (_req, res) => {
      this.log.warn("stt refused", { status: res.statusCode });
      this.events.onError?.(res.statusCode === 401 || res.statusCode === 403 ? "KEY_REJECTED" : "UNAVAILABLE", true);
    });
    socket.on("error", () => this.log.warn("stt socket error"));
    socket.on("close", (code) => {
      clearInterval(this.ping);
      if (!this.closed) {
        this.log.warn("stt closed; reopening", { code });
        // Reopen so a dropped connection does not end the call.
        setTimeout(() => !this.closed && this.open(), 300);
      }
    });
  }

  private handle(raw: string) {
    let message: { event?: string; text?: string; code?: string; is_fatal?: boolean; message?: string };
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    switch (message.event) {
      case "vad.speech_start":
        this.events.onSpeechStart?.();
        break;
      case "vad.speech_end":
        this.events.onSpeechEnd?.();
        break;
      case "transcript.final":
        this.events.onFinal((message.text ?? "").trim());
        break;
      case "error":
        this.log.warn("stt error", { code: message.code, fatal: message.is_fatal, detail: message.message });
        this.events.onError?.(message.code ?? "UNKNOWN", Boolean(message.is_fatal));
        break;
    }
  }

  /** Raw 8 kHz PCM16 little-endian bytes. */
  send(bytes: Buffer): void {
    const message = JSON.stringify({ event: "audio_input", audio: bytes.toString("base64") });
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(message);
    else if (this.queue.length < 100) this.queue.push(message);
  }

  close(): void {
    this.closed = true;
    clearInterval(this.ping);
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ event: "end" }));
    this.socket?.close();
  }
}
