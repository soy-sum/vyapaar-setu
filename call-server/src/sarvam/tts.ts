// Sarvam Bulbul text-to-speech straight in telephone format (8 kHz linear16), so nothing
// needs converting. docs.sarvam.ai/api-reference/text-to-speech/stream (WebSocket) and
// /convert (REST), read 7 Dec 2026.

import WebSocket from "ws";
import { stripWavHeader } from "../audio.js";
import type { Log } from "../log.js";
import { SARVAM_LANGUAGE } from "./stt.js";

const model = () => process.env.SARVAM_TTS_MODEL?.trim() || "bulbul:v3";
const speaker = () => process.env.SARVAM_TTS_SPEAKER?.trim() || "shubh";

/** Strips a WAV header if a piece of audio starts with one (the docs don't say whether linear16 has one). */
function pcmOnly(base64: string): Buffer {
  return stripWavHeader(Buffer.from(base64, "base64"));
}

/** One request, whole answer. Used for cached fixed phrases and when streaming fails. */
export async function synthesizeRest(apiKey: string, text: string, language: string, fetchImpl: typeof fetch = fetch): Promise<Buffer> {
  const response = await fetchImpl("https://api.sarvam.ai/text-to-speech", {
    method: "POST",
    headers: { "api-subscription-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      language_code: SARVAM_LANGUAGE[language] ?? language,
      model: model(),
      speaker: speaker(),
      speech_sample_rate: 8000,
      output_audio_codec: "linear16",
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? "KEY_REJECTED" : `TTS_${response.status}`);
  const audio = ((await response.json()) as { audios?: string[] }).audios?.[0];
  if (!audio) throw new Error("BAD_RESPONSE");
  return pcmOnly(audio);
}

/**
 * A kept-open streaming connection for one leg: each `speak` sends the text and a flush, and
 * hands audio on as it arrives. Speaking is one at a time.
 */
export class SarvamTtsStream {
  private socket?: WebSocket;
  private opening?: Promise<WebSocket>;
  private current?: { onAudio: (pcm: Buffer) => void; done: () => void; fail: (error: Error) => void; first: boolean };
  private chain: Promise<void> = Promise.resolve();
  private keepAlive?: NodeJS.Timeout;

  constructor(private readonly apiKey: string, private readonly language: string, private readonly log: Log) {}

  private connect(): Promise<WebSocket> {
    if (this.socket?.readyState === WebSocket.OPEN) return Promise.resolve(this.socket);
    if (this.opening) return this.opening;
    const url = `wss://api.sarvam.ai/text-to-speech/ws?${new URLSearchParams({ model: model(), send_completion_event: "true" })}`;
    this.opening = new Promise<WebSocket>((resolve, reject) => {
      const socket = new WebSocket(url, { headers: { "Api-Subscription-Key": this.apiKey } });
      const timer = setTimeout(() => {
        socket.terminate();
        reject(new Error("TTS_CONNECT_TIMEOUT"));
      }, 4000);
      socket.on("open", () => {
        clearTimeout(timer);
        socket.send(JSON.stringify({
          type: "config",
          data: {
            language_code: SARVAM_LANGUAGE[this.language] ?? this.language,
            speaker: speaker(),
            speech_sample_rate: "8000",
            output_audio_codec: "linear16",
            min_buffer_size: 30,
          },
        }));
        this.socket = socket;
        this.keepAlive = setInterval(() => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify({ type: "ping" })), 30_000);
        resolve(socket);
      });
      socket.on("unexpected-response", (_req, res) => {
        clearTimeout(timer);
        reject(new Error(res.statusCode === 401 || res.statusCode === 403 ? "KEY_REJECTED" : `TTS_${res.statusCode}`));
      });
      socket.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      socket.on("message", (data) => this.handle(data.toString()));
      socket.on("close", () => {
        clearInterval(this.keepAlive);
        this.socket = undefined;
        this.current?.fail(new Error("TTS_CLOSED"));
      });
    }).finally(() => {
      this.opening = undefined;
    });
    return this.opening;
  }

  private handle(raw: string) {
    let message: { type?: string; data?: { audio?: string; event_type?: string; message?: string; code?: number } };
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    const current = this.current;
    if (message.type === "audio" && message.data?.audio && current) {
      const bytes = Buffer.from(message.data.audio, "base64");
      current.onAudio(current.first ? stripWavHeader(bytes) : bytes);
      current.first = false;
    } else if (message.type === "event" && message.data?.event_type === "final") {
      current?.done();
    } else if (message.type === "error") {
      this.log.warn("tts error", { code: message.data?.code, detail: message.data?.message });
      current?.fail(new Error(`TTS_${message.data?.code ?? "ERROR"}`));
    }
  }

  /** Opens the connection ahead of the first sentence. */
  warm(): void {
    this.connect().catch((error) => this.log.warn("tts warm-up failed", { error: String(error.message ?? error) }));
  }

  speak(text: string, onAudio: (pcm: Buffer) => void): Promise<void> {
    const run = async () => {
      try {
        const socket = await this.connect();
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => finish(new Error("TTS_TIMEOUT")), 15_000);
          const finish = (error?: Error) => {
            clearTimeout(timer);
            this.current = undefined;
            if (error) reject(error);
            else resolve();
          };
          this.current = { onAudio, done: () => finish(), fail: finish, first: true };
          socket.send(JSON.stringify({ type: "text", data: { text } }));
          socket.send(JSON.stringify({ type: "flush" }));
        });
      } catch (error) {
        this.log.warn("tts stream failed; using REST", { error: String((error as Error).message ?? error) });
        onAudio(await synthesizeRest(this.apiKey, text, this.language));
      }
    };
    const next = this.chain.then(run, run);
    this.chain = next.catch(() => {});
    return next;
  }

  close(): void {
    clearInterval(this.keepAlive);
    this.socket?.close();
  }
}
