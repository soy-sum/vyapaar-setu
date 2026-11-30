"use client";

export const MIN_RECORDING_MS = 600;
/** Sarvam takes up to 30 seconds; stop a little before. */
export const MAX_RECORDING_MS = 28_000;

export interface Recording {
  audio: Blob;
  durationMs: number;
  /** When the speaker let go. Latency is measured from here. */
  endedAt: number;
}

export type MicProblem = "denied" | "missing" | "unsupported";

export class MicError extends Error {
  constructor(readonly problem: MicProblem) {
    super(problem);
  }
}

const FORMATS = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

/** Keeps the microphone open between turns, so the first word is never clipped. */
export class Recorder {
  private stream: MediaStream | null = null;
  private opening: Promise<MediaStream> | null = null;
  private active: MediaRecorder | null = null;
  private closed = false;

  /** For the level meter. */
  get mediaStream() {
    return this.stream;
  }

  get ready() {
    return this.stream?.getAudioTracks().some((track) => track.readyState === "live") ?? false;
  }

  async open(): Promise<void> {
    this.closed = false;
    if (this.ready) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw new MicError("unsupported");
    this.opening ??= navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    try {
      const stream = await this.opening;
      if (this.closed) stream.getTracks().forEach((track) => track.stop());
      else this.stream = stream;
    } catch (error) {
      const name = error instanceof DOMException ? error.name : "";
      throw new MicError(name === "NotFoundError" || name === "NotReadableError" ? "missing" : "denied");
    } finally {
      this.opening = null;
    }
  }

  /** Starts now. The promise settles when finish() is called or the limit is reached. */
  start(): { done: Promise<Recording>; finish: () => void } {
    if (!this.stream) throw new MicError("missing");
    const mimeType = FORMATS.find((format) => MediaRecorder.isTypeSupported(format));
    const recorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
    this.active = recorder;
    const chunks: Blob[] = [];
    const startedAt = performance.now();
    let endedAt = 0;
    const finish = () => {
      if (recorder.state === "inactive") return;
      endedAt = performance.now();
      recorder.stop();
    };
    const limit = setTimeout(finish, MAX_RECORDING_MS);
    const done = new Promise<Recording>((resolve) => {
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        clearTimeout(limit);
        endedAt ||= performance.now();
        if (this.active === recorder) this.active = null;
        resolve({ audio: new Blob(chunks, { type: recorder.mimeType || mimeType || "audio/webm" }), durationMs: endedAt - startedAt, endedAt });
      };
      recorder.onerror = () => finish();
    });
    recorder.start();
    return { done, finish };
  }

  close() {
    this.closed = true;
    if (this.active && this.active.state !== "inactive") this.active.stop();
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
  }
}
