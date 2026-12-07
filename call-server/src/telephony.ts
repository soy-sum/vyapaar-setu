// What the rest of the server sees of the phone network. Everything provider-specific lives
// behind this interface (today: ExotelAdapter).
//
// Change from SPEC-phone-calls 3.1: every method names the leg together with its session
// (a LegRef), because one process can hold more than one call.

export type Leg = "seller" | "buyer";

export interface LegRef {
  sessionId: string;
  leg: Leg;
}

export type LegEvent = "answered" | "connected" | "ended" | "no_answer" | "busy" | "failed";

export interface TelephonyAdapter {
  dial(to: string, leg: Leg, sessionId: string): Promise<{ callId: string }>;
  /** 8 kHz mono PCM16, as it arrives. */
  onAudio(cb: (ref: LegRef, pcm16: Int16Array) => void): void;
  onDtmf(cb: (ref: LegRef, digit: string) => void): void;
  /** "connected" means the audio stream is open and sendAudio will be heard. */
  onLegEvent(cb: (ref: LegRef, event: LegEvent) => void): void;
  /** Exotel replies to a mark once everything sent before it has played. */
  onMark(cb: (ref: LegRef, name: string) => void): void;
  /** Queues audio; the adapter handles framing and encoding. */
  sendAudio(ref: LegRef, pcm16: Int16Array): void;
  /** Sends any queued audio, then the mark. */
  sendMark(ref: LegRef, name: string): void;
  /** Drops audio that has not started playing (barge-in). */
  clear(ref: LegRef): void;
  hangup(ref: LegRef): Promise<void>;
}

export const refKey = ({ sessionId, leg }: LegRef) => `${sessionId}:${leg}`;
