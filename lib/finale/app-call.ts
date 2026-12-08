"use client";

// The seller's side of an app-to-phone call, in her browser: microphone to the call server,
// Setu's audio back to her speakers, and the on-screen Yes / No / End. The wire format is
// described in call-server/src/browser/legs.ts.

import { bytesToFloat, CALL_RATE, Downsampler, Framer, int16ToBytes, level } from "./pcm";

export type AppCallStatus = "starting" | "joining" | "live" | "ended" | "failed";

export interface AppCallView {
  status: AppCallStatus;
  /** The call's phase, from the call server. */
  phase: string | null;
  /** Whether her voice counts right now (the call server listens to her). */
  open: boolean;
  /** Setu's audio is playing on her side. */
  playing: boolean;
  muted: boolean;
  level: number;
  endReason: string | null;
  error: string | null;
}

const INITIAL: AppCallView = { status: "starting", phase: null, open: false, playing: false, muted: false, level: 0, endReason: null, error: null };

export class AppCall {
  view: AppCallView = { ...INITIAL };
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private socket: WebSocket | null = null;
  private nextAt = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private markTimers = new Set<ReturnType<typeof setTimeout>>();
  private lastLevelAt = 0;

  constructor(private readonly onChange: (view: AppCallView) => void) {}

  private set(patch: Partial<AppCallView>) {
    this.view = { ...this.view, ...patch };
    this.onChange(this.view);
  }

  /**
   * Must run inside the click that starts the call, so the browser allows the microphone
   * and sound. Returns false if the microphone was refused.
   */
  async prepare(): Promise<boolean> {
    try {
      this.context = new AudioContext();
      await this.context.resume();
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      await this.context.audioWorklet.addModule("/setu-mic-worklet.js");
      return true;
    } catch (error) {
      const denied = (error as DOMException)?.name === "NotAllowedError";
      this.fail(denied ? "Microphone blocked. Allow it for this site and try again." : "Could not start the microphone or sound on this browser.");
      return false;
    }
  }

  /** Joins the call with the single-use link the server gave. */
  join(url: string): void {
    const context = this.context;
    const stream = this.stream;
    if (!context || !stream) return;
    this.set({ status: "joining" });
    const socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";
    this.socket = socket;

    const mic = context.createMediaStreamSource(stream);
    const worklet = new AudioWorkletNode(context, "setu-mic");
    const downsampler = new Downsampler(context.sampleRate, CALL_RATE);
    const framer = new Framer();
    worklet.port.onmessage = (event: MessageEvent<Float32Array>) => {
      const now = performance.now();
      if (now - this.lastLevelAt > 120) {
        this.lastLevelAt = now;
        this.set({ level: this.view.muted ? 0 : level(event.data) });
      }
      if (socket.readyState !== WebSocket.OPEN) return;
      const samples = downsampler.push(event.data);
      for (const frame of framer.push(samples)) {
        // Muted: silence keeps the line alive without sending her voice.
        socket.send(int16ToBytes(this.view.muted ? new Int16Array(frame.length) : frame));
      }
    };
    mic.connect(worklet);

    socket.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) return this.play(event.data);
      let message: { type?: string; name?: string; phase?: string; open?: boolean; reason?: string };
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (message.type === "ready") this.set({ status: "live" });
      else if (message.type === "phase") this.set({ phase: message.phase ?? null, open: Boolean(message.open) });
      else if (message.type === "mark" && message.name) this.afterPlayback(message.name);
      else if (message.type === "clear") this.stopPlayback();
      else if (message.type === "ended") this.set({ endReason: message.reason ?? null });
    };
    socket.onclose = (event) => {
      if (this.view.status === "joining") this.fail(event.code === 1008 ? "This call link was already used or has expired." : "Could not reach the call server.");
      else this.finish();
    };
  }

  /** Setu's audio, 8 kHz, queued to play straight after what is already playing. */
  private play(bytes: ArrayBuffer) {
    const context = this.context;
    if (!context) return;
    const samples = bytesToFloat(bytes);
    if (samples.length === 0) return;
    const buffer = context.createBuffer(1, samples.length, CALL_RATE);
    buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    const at = Math.max(context.currentTime + 0.02, this.nextAt);
    source.start(at);
    this.nextAt = at + buffer.duration;
    this.sources.add(source);
    this.set({ playing: true });
    source.onended = () => {
      this.sources.delete(source);
      if (this.sources.size === 0) this.set({ playing: false });
    };
  }

  /** Tells the server when everything sent before this mark has finished playing. */
  private afterPlayback(name: string) {
    const context = this.context;
    const wait = context ? Math.max(0, this.nextAt - context.currentTime) * 1000 : 0;
    const timer = setTimeout(() => {
      this.markTimers.delete(timer);
      if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: "played", name }));
    }, wait + 30);
    this.markTimers.add(timer);
  }

  private stopPlayback() {
    for (const source of this.sources) source.stop();
    this.sources.clear();
    this.nextAt = 0;
    this.set({ playing: false });
  }

  setMuted(muted: boolean) {
    this.set({ muted, level: muted ? 0 : this.view.level });
  }

  /** On-screen Yes (1) or No (2), like a phone keypad. */
  press(digit: "1" | "2") {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: "key", digit }));
  }

  hangup() {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: "hangup" }));
    this.finish();
  }

  private fail(error: string) {
    this.cleanup();
    this.set({ status: "failed", error });
  }

  private finish() {
    this.cleanup();
    if (this.view.status !== "failed") this.set({ status: "ended", playing: false, level: 0 });
  }

  private cleanup() {
    for (const timer of this.markTimers) clearTimeout(timer);
    this.markTimers.clear();
    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        // already stopped
      }
    }
    this.sources.clear();
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    if (this.socket && this.socket.readyState <= WebSocket.OPEN) this.socket.close();
    this.socket = null;
    void this.context?.close().catch(() => {});
    this.context = null;
  }
}
