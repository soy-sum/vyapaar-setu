// The seller's side of an app-to-phone call: her browser instead of a phone. It speaks the
// same TelephonyAdapter interface as Exotel, so the coordinator, deal engine and records
// do not know the difference.
//
// Wire format on /browser/<join token>:
//   binary frames, both ways: 8 kHz mono PCM16 little-endian (the same audio as a phone leg)
//   server → browser JSON: {type:"ready"} {type:"mark",name} {type:"clear"} {type:"phase",phase,open}
//                          {type:"ended",reason?}
//   browser → server JSON: {type:"played",name} (that mark's audio has finished playing)
//                          {type:"key",digit} (on-screen Yes = 1, No = 2) {type:"hangup"}
//
// The join token is random, single use, bound to one call, and expires if not used in time.
// The browser never sees WEBHOOK_SECRET.

import { randomBytes } from "node:crypto";
import type { WebSocket } from "ws";
import { bufferToPcm, pcmToBuffer } from "../audio.js";
import type { Log } from "../log.js";
import { refKey, type Leg, type LegEvent, type LegRef, type TelephonyAdapter } from "../telephony.js";

interface BrowserLeg {
  ref: LegRef;
  token: string;
  socket?: WebSocket;
  used: boolean;
  ended: boolean;
  timer: NodeJS.Timeout;
}

export const JOIN_TIMEOUT_MS = 90_000;

export class BrowserLegs implements TelephonyAdapter {
  private readonly legs = new Map<string, BrowserLeg>();
  private readonly byToken = new Map<string, string>();
  private audioCbs: ((ref: LegRef, pcm: Int16Array) => void)[] = [];
  private dtmfCbs: ((ref: LegRef, digit: string) => void)[] = [];
  private eventCbs: ((ref: LegRef, event: LegEvent) => void)[] = [];
  private markCbs: ((ref: LegRef, name: string) => void)[] = [];

  constructor(private readonly log: Log, private readonly joinTimeoutMs = JOIN_TIMEOUT_MS) {}

  onAudio(cb: (ref: LegRef, pcm: Int16Array) => void) { this.audioCbs.push(cb); }
  onDtmf(cb: (ref: LegRef, digit: string) => void) { this.dtmfCbs.push(cb); }
  onLegEvent(cb: (ref: LegRef, event: LegEvent) => void) { this.eventCbs.push(cb); }
  onMark(cb: (ref: LegRef, name: string) => void) { this.markCbs.push(cb); }

  private emit(ref: LegRef, event: LegEvent) {
    this.log.info("browser leg", { leg: refKey(ref), event });
    for (const cb of this.eventCbs) cb(ref, event);
  }

  /** Sets up a browser leg before the call starts; returns its join token. */
  register(sessionId: string, leg: Leg = "seller"): string {
    const ref = { sessionId, leg };
    const token = randomBytes(24).toString("hex");
    const timer = setTimeout(() => {
      const state = this.legs.get(refKey(ref));
      if (state && !state.socket && !state.ended) {
        state.ended = true;
        this.byToken.delete(token);
        this.emit(ref, "no_answer");
      }
    }, this.joinTimeoutMs);
    timer.unref?.();
    this.legs.set(refKey(ref), { ref, token, used: false, ended: false, timer });
    this.byToken.set(token, refKey(ref));
    return token;
  }

  has(ref: LegRef): boolean {
    return this.legs.has(refKey(ref));
  }

  /** Nothing to ring: the browser joins by itself. If it already has, say so. */
  async dial(_to: string, leg: Leg, sessionId: string): Promise<{ callId: string }> {
    const state = this.legs.get(refKey({ sessionId, leg }));
    if (!state) throw new Error("NOT_A_BROWSER_LEG");
    if (state.socket) queueMicrotask(() => this.emit(state.ref, "connected"));
    return { callId: `browser:${sessionId}` };
  }

  /** A browser opened /browser/<token>. Returns false if the token is unknown, used or expired. */
  attach(socket: WebSocket, token: string): boolean {
    const key = this.byToken.get(token);
    const state = key ? this.legs.get(key) : undefined;
    if (!state || state.used || state.ended) {
      this.log.warn("browser join refused", { known: Boolean(state), used: state?.used ?? null });
      return false;
    }
    state.used = true;
    this.byToken.delete(token);
    clearTimeout(state.timer);
    state.socket = socket;
    socket.on("message", (data, isBinary) => {
      if (isBinary) {
        const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
        if (bytes.length >= 2) for (const cb of this.audioCbs) cb(state.ref, bufferToPcm(bytes));
        return;
      }
      let message: { type?: string; name?: unknown; digit?: unknown };
      try {
        message = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (message.type === "played" && typeof message.name === "string") for (const cb of this.markCbs) cb(state.ref, message.name);
      else if (message.type === "key" && typeof message.digit === "string" && /^[0-9]$/.test(message.digit)) for (const cb of this.dtmfCbs) cb(state.ref, message.digit);
      else if (message.type === "hangup") socket.close(1000, "hung up");
    });
    socket.on("close", () => {
      state.socket = undefined;
      if (!state.ended) {
        state.ended = true;
        this.emit(state.ref, "ended");
      }
    });
    this.send(state, JSON.stringify({ type: "ready" }));
    this.emit(state.ref, "connected");
    return true;
  }

  private send(state: BrowserLeg, data: string | Buffer) {
    if (state.socket?.readyState === 1) state.socket.send(data);
  }

  sendAudio(ref: LegRef, pcm: Int16Array): void {
    const state = this.legs.get(refKey(ref));
    if (state) this.send(state, pcmToBuffer(pcm));
  }

  sendMark(ref: LegRef, name: string): void {
    const state = this.legs.get(refKey(ref));
    if (state) this.send(state, JSON.stringify({ type: "mark", name }));
  }

  clear(ref: LegRef): void {
    const state = this.legs.get(refKey(ref));
    if (state) this.send(state, JSON.stringify({ type: "clear" }));
  }

  /** What the seller's screen shows: the call's phase and whether her voice counts right now. */
  notify(sessionId: string, message: { type: "phase"; phase: string; open: boolean } | { type: "ended"; reason: string } | { type: "live"; view: unknown }): void {
    const state = this.legs.get(refKey({ sessionId, leg: "seller" }));
    if (state) this.send(state, JSON.stringify(message));
  }

  async hangup(ref: LegRef): Promise<void> {
    const state = this.legs.get(refKey(ref));
    if (!state) return;
    clearTimeout(state.timer);
    state.socket?.close(1000, "call ended");
  }
}

/** Routes each leg to the browser (app calls, seller side) or to Exotel (everything else). */
export class TelephonyRouter implements TelephonyAdapter {
  constructor(private readonly phone: TelephonyAdapter, readonly browser: BrowserLegs) {}

  private pick(ref: LegRef): TelephonyAdapter {
    return this.browser.has(ref) ? this.browser : this.phone;
  }

  dial(to: string, leg: Leg, sessionId: string) {
    return this.pick({ sessionId, leg }).dial(to, leg, sessionId);
  }
  onAudio(cb: (ref: LegRef, pcm: Int16Array) => void) { this.phone.onAudio(cb); this.browser.onAudio(cb); }
  onDtmf(cb: (ref: LegRef, digit: string) => void) { this.phone.onDtmf(cb); this.browser.onDtmf(cb); }
  onLegEvent(cb: (ref: LegRef, event: LegEvent) => void) { this.phone.onLegEvent(cb); this.browser.onLegEvent(cb); }
  onMark(cb: (ref: LegRef, name: string) => void) { this.phone.onMark(cb); this.browser.onMark(cb); }
  sendAudio(ref: LegRef, pcm: Int16Array) { this.pick(ref).sendAudio(ref, pcm); }
  sendMark(ref: LegRef, name: string) { this.pick(ref).sendMark(ref, name); }
  clear(ref: LegRef) { this.pick(ref).clear(ref); }
  hangup(ref: LegRef) { return this.pick(ref).hangup(ref); }
}
