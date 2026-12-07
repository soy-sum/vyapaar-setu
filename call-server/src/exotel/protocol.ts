// Exotel Voicebot applet WebSocket messages, from developer.exotel.com/docs/agentstream
// (stream-voicebot-applet, read 7 Dec 2026). All keys are snake_case JSON.

export type ExotelInbound =
  | { event: "connected" }
  | { event: "start"; streamSid: string; callSid: string; from?: string; to?: string; customParameters: Record<string, string>; sampleRate?: number }
  | { event: "media"; streamSid?: string; payload: string; chunk?: number; timestampMs?: number }
  | { event: "dtmf"; digit: string }
  | { event: "mark"; name: string }
  | { event: "stop"; reason?: string }
  | { event: "clear" };

const text = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : undefined);
const object = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});

/** Returns null for anything that is not a message we understand. */
export function parseInbound(raw: string): ExotelInbound | null {
  let message: Record<string, unknown>;
  try {
    message = object(JSON.parse(raw));
  } catch {
    return null;
  }
  switch (message.event) {
    case "connected":
      return { event: "connected" };
    case "start": {
      const start = object(message.start);
      const format = object(start.media_format);
      const params = object(start.custom_parameters);
      const rate = Number(text(format.sample_rate));
      return {
        event: "start",
        streamSid: text(message.stream_sid) ?? text(start.stream_sid) ?? "",
        callSid: text(start.call_sid) ?? "",
        from: text(start.from),
        to: text(start.to),
        customParameters: Object.fromEntries(Object.entries(params).flatMap(([key, value]) => (text(value) === undefined ? [] : [[key, text(value)!]]))),
        sampleRate: Number.isFinite(rate) && rate > 0 ? rate : undefined,
      };
    }
    case "media": {
      const media = object(message.media);
      const payload = text(media.payload);
      if (payload === undefined) return null;
      const timestamp = Number(text(media.timestamp));
      return {
        event: "media",
        streamSid: text(message.stream_sid),
        payload,
        chunk: typeof media.chunk === "number" ? media.chunk : undefined,
        timestampMs: Number.isFinite(timestamp) ? timestamp : undefined,
      };
    }
    case "dtmf": {
      const digit = text(object(message.dtmf).digit);
      return digit === undefined ? null : { event: "dtmf", digit };
    }
    case "mark": {
      const name = text(object(message.mark).name);
      return name === undefined ? null : { event: "mark", name };
    }
    case "stop":
      return { event: "stop", reason: text(object(message.stop).reason) };
    case "clear":
      return { event: "clear" };
    default:
      return null;
  }
}

export const mediaMessage = (streamSid: string, payload: string) => JSON.stringify({ event: "media", stream_sid: streamSid, media: { payload } });
export const markMessage = (streamSid: string, name: string) => JSON.stringify({ event: "mark", stream_sid: streamSid, mark: { name } });
export const clearMessage = (streamSid: string) => JSON.stringify({ event: "clear", stream_sid: streamSid });
