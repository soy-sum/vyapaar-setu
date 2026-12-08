// All Exotel-specific code. Sources, read 7 Dec 2026:
// - developer.exotel.com/docs/voice-v1/api-reference/connect-to-flow (outgoing call into our flow)
// - developer.exotel.com/docs/voice-v1/api-reference/status-callback
// - developer.exotel.com/docs/agentstream/stream-voicebot-applet (dynamic URL, WebSocket events)

import type { WebSocket } from "ws";
import { base64ToPcm, OutgoingChunker, pcmToBuffer } from "../audio.js";
import { EXOTEL_KEYS, hostOnly, maskPhone, requireSettings } from "../config.js";
import type { Log } from "../log.js";
import { refKey, type Leg, type LegEvent, type LegRef, type TelephonyAdapter } from "../telephony.js";
import { clearMessage, markMessage, mediaMessage, parseInbound } from "./protocol.js";

export class ExotelError extends Error {
  constructor(readonly code: "DIAL_REJECTED" | "DIAL_FAILED" | "BAD_RESPONSE", readonly status?: number) {
    super(code);
  }
}

interface LegState {
  ref: LegRef;
  phone: string;
  callSid: string;
  socket?: WebSocket;
  streamSid?: string;
  chunker?: OutgoingChunker;
  ended: boolean;
}

type Fetch = typeof fetch;

/** Exotel's examples use +91 numbers; a bare 10-digit Indian number gets +91. */
export function indianNumber(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, "");
  if (/^\d{10}$/.test(digits)) return `+91${digits}`;
  if (/^0\d{10}$/.test(digits)) return `+91${digits.slice(1)}`;
  if (/^91\d{10}$/.test(digits)) return `+${digits}`;
  return digits;
}

/** Status callback values → our events. "answered" comes as an EventType. */
export function legEventFromStatus(status: string | undefined, eventType: string | undefined): LegEvent | null {
  if (eventType === "answered") return "answered";
  switch (status) {
    case "completed":
      return "ended";
    case "no-answer":
    case "canceled":
      return "no_answer";
    case "busy":
      return "busy";
    case "failed":
      return "failed";
    case "in-progress":
      return eventType === "terminal" ? null : "answered";
    default:
      return null;
  }
}

export class ExotelAdapter implements TelephonyAdapter {
  private readonly legs = new Map<string, LegState>();
  private readonly bySid = new Map<string, string>();
  private audioCbs: ((ref: LegRef, pcm: Int16Array) => void)[] = [];
  private dtmfCbs: ((ref: LegRef, digit: string) => void)[] = [];
  private eventCbs: ((ref: LegRef, event: LegEvent) => void)[] = [];
  private markCbs: ((ref: LegRef, name: string) => void)[] = [];

  constructor(
    private readonly log: Log,
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly fetchImpl: Fetch = fetch,
  ) {}

  onAudio(cb: (ref: LegRef, pcm: Int16Array) => void) { this.audioCbs.push(cb); }
  onDtmf(cb: (ref: LegRef, digit: string) => void) { this.dtmfCbs.push(cb); }
  onLegEvent(cb: (ref: LegRef, event: LegEvent) => void) { this.eventCbs.push(cb); }
  onMark(cb: (ref: LegRef, name: string) => void) { this.markCbs.push(cb); }

  private emit(ref: LegRef, event: LegEvent) {
    this.log.info("leg", { leg: refKey(ref), event });
    for (const cb of this.eventCbs) cb(ref, event);
  }

  async dial(to: string, leg: Leg, sessionId: string): Promise<{ callId: string }> {
    const s = requireSettings(EXOTEL_KEYS, this.env);
    const host = hostOnly(s.PUBLIC_HOST);
    const body = new URLSearchParams({
      From: indianNumber(to),
      CallerId: s.EXOPHONE,
      Url: `http://my.exotel.com/${s.EXOTEL_SID}/exoml/start_voice/${s.EXOTEL_APP_ID}`,
      CallType: "trans",
      TimeOut: "30",
      TimeLimit: "1800",
      StatusCallback: `https://${host}/exotel/status?token=${encodeURIComponent(s.WEBHOOK_SECRET)}`,
      StatusCallbackContentType: "application/json",
      CustomField: `${sessionId}:${leg}`,
    });
    // The docs call this an array of "terminal" and/or "answered"; Exotel's form encoding
    // for arrays is indexed keys.
    body.append("StatusCallbackEvents[0]", "terminal");
    body.append("StatusCallbackEvents[1]", "answered");

    const url = `https://${hostOnly(s.EXOTEL_SUBDOMAIN)}/v1/Accounts/${s.EXOTEL_SID}/Calls/connect.json`;
    const auth = Buffer.from(`${s.EXOTEL_API_KEY}:${s.EXOTEL_API_TOKEN}`).toString("base64");
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "POST",
        headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body,
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new ExotelError("DIAL_FAILED");
    }
    const json = (await response.json().catch(() => null)) as { Call?: { Sid?: unknown }; RestException?: { Message?: unknown } } | null;
    if (!response.ok) {
      // Exotel's message is safe to log (it never carries our key) and says what is wrong,
      // e.g. a number that is not whitelisted on a trial account.
      this.log.warn("dial refused", { leg, to: maskPhone(to), status: response.status, message: String(json?.RestException?.Message ?? "") });
      throw new ExotelError(response.status === 401 || response.status === 403 ? "DIAL_REJECTED" : "DIAL_FAILED", response.status);
    }
    const callSid = json?.Call?.Sid;
    if (typeof callSid !== "string" || callSid === "") throw new ExotelError("BAD_RESPONSE", response.status);

    const ref = { sessionId, leg };
    this.legs.set(refKey(ref), { ref, phone: to, callSid, ended: false });
    this.bySid.set(callSid, refKey(ref));
    this.log.info("dialled", { leg: refKey(ref), to: maskPhone(to), callSid });
    return { callId: callSid };
  }

  /** GET /exotel/voicebot-url: Exotel asks where to stream this call's audio. */
  voicebotUrl(query: URLSearchParams): { url: string } | null {
    const s = requireSettings(["PUBLIC_HOST", "WEBHOOK_SECRET"], this.env);
    const callSid = query.get("CallSid") ?? "";
    let key = this.bySid.get(callSid);
    if (!key) {
      // Not documented whether this CallSid always matches the one Calls/connect returned.
      // Fall back to the one leg we dialled that has no audio yet.
      const waiting = [...this.legs.entries()].filter(([, state]) => !state.socket && !state.ended);
      if (waiting.length === 1) {
        key = waiting[0][0];
        this.log.warn("voicebot-url: unknown CallSid, using the only waiting leg", { callSid, leg: key });
      } else {
        this.log.warn("voicebot-url: unknown CallSid", { callSid, waiting: waiting.length });
        return null;
      }
    }
    const { ref } = this.legs.get(key)!;
    // The token goes in the path: Exotel adds its own query parameters to this address, and
    // on the first real call (8 Dec 2026) a query-string token no longer matched.
    const params = new URLSearchParams({ session: ref.sessionId, leg: ref.leg });
    this.log.info("voicebot-url answered", { leg: key, callSid });
    return { url: `wss://${hostOnly(s.PUBLIC_HOST)}/media/${encodeURIComponent(s.WEBHOOK_SECRET)}?${params}` };
  }

  /** POST /exotel/status. Accepts JSON or form fields. */
  statusCallback(fields: Record<string, string>): void {
    const key = this.bySid.get(fields.CallSid ?? "") ?? (fields.CustomField && this.legs.has(fields.CustomField) ? fields.CustomField : undefined);
    const event = legEventFromStatus(fields.Status, fields.EventType);
    this.log.info("status callback", { callSid: fields.CallSid, status: fields.Status, eventType: fields.EventType, known: Boolean(key) });
    if (!key || !event) return;
    const state = this.legs.get(key)!;
    if (event === "answered") return this.emit(state.ref, "answered");
    if (state.ended) return;
    state.ended = true;
    this.emit(state.ref, event);
  }

  /** Which leg a "start" message belongs to: our session and leg if Exotel passed them on, else its call id. */
  private legFromStart(message: { callSid: string; customParameters: Record<string, string> }): LegState | undefined {
    const { session, leg } = message.customParameters;
    const byParams = session && leg ? this.legs.get(`${session}:${leg}`) : undefined;
    const bySid = this.bySid.get(message.callSid);
    return byParams ?? (bySid ? this.legs.get(bySid) : undefined);
  }

  /**
   * A WebSocket opened on /media (the token is checked by the server). The session and leg
   * normally come in the address; if Exotel dropped them, the socket is matched to its call
   * by the call id or custom parameters in Exotel's first "start" message.
   */
  attachSocket(socket: WebSocket, sessionId: string, leg: string): boolean {
    let state = sessionId && leg ? this.legs.get(`${sessionId}:${leg}`) : undefined;
    if (sessionId && leg && !state) {
      this.log.warn("media socket for unknown leg", { leg: `${sessionId}:${leg}` });
      return false;
    }
    const bind = (found: LegState) => {
      state = found;
      found.socket = socket;
    };
    if (state) bind(state);
    // Until it is matched, a socket may only say "connected" or "start".
    const unmatched = setTimeout(() => {
      if (!state) {
        this.log.warn("media socket never matched to a call");
        socket.close(1008, "unknown call");
      }
    }, 10_000);
    socket.on("message", (data, isBinary) => {
      if (isBinary) return;
      const message = parseInbound(data.toString());
      if (!message) return;
      if (!state) {
        if (message.event !== "start") return;
        const found = this.legFromStart(message);
        if (!found) {
          this.log.warn("media socket for unknown call", { callSid: message.callSid, params: Object.keys(message.customParameters) });
          socket.close(1008, "unknown call");
          return;
        }
        bind(found);
      }
      const current = state!;
      const key = refKey(current.ref);
      switch (message.event) {
        case "start":
          clearTimeout(unmatched);
          current.streamSid = message.streamSid;
          current.chunker = new OutgoingChunker((chunk) => this.sendRaw(current, mediaMessage(message.streamSid, chunk.toString("base64"))));
          this.log.info("stream start", { leg: key, callSid: message.callSid, sampleRate: message.sampleRate ?? "default" });
          if (message.sampleRate && message.sampleRate !== 8000) this.log.warn("unexpected sample rate; set 8000 in the Voicebot applet", { sampleRate: message.sampleRate });
          this.emit(current.ref, "connected");
          break;
        case "media":
          for (const cb of this.audioCbs) cb(current.ref, base64ToPcm(message.payload));
          break;
        case "dtmf":
          for (const cb of this.dtmfCbs) cb(current.ref, message.digit);
          break;
        case "mark":
          for (const cb of this.markCbs) cb(current.ref, message.name);
          break;
        case "stop":
          this.log.info("stream stop", { leg: key, reason: message.reason });
          break;
      }
    });
    socket.on("close", () => {
      clearTimeout(unmatched);
      if (!state) return;
      state.socket = undefined;
      if (!state.ended) {
        state.ended = true;
        this.emit(state.ref, "ended");
      }
    });
    return true;
  }

  private sendRaw(state: LegState, message: string) {
    if (state.socket?.readyState === 1) state.socket.send(message);
  }

  private ready(ref: LegRef): LegState | undefined {
    const state = this.legs.get(refKey(ref));
    return state?.streamSid && state.chunker ? state : undefined;
  }

  sendAudio(ref: LegRef, pcm: Int16Array): void {
    this.ready(ref)?.chunker!.push(pcmToBuffer(pcm));
  }

  sendMark(ref: LegRef, name: string): void {
    const state = this.ready(ref);
    if (!state) return;
    state.chunker!.end();
    this.sendRaw(state, markMessage(state.streamSid!, name));
  }

  clear(ref: LegRef): void {
    const state = this.ready(ref);
    if (!state) return;
    state.chunker!.reset();
    this.sendRaw(state, clearMessage(state.streamSid!));
  }

  /** Closing our socket ends the Voicebot applet; the flow then runs Hangup. */
  async hangup(ref: LegRef): Promise<void> {
    this.legs.get(refKey(ref))?.socket?.close(1000, "done");
  }

  /** For logs and tests. */
  legOf(callSid: string): LegRef | undefined {
    const key = this.bySid.get(callSid);
    return key ? this.legs.get(key)?.ref : undefined;
  }
}
