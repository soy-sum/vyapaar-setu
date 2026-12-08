import { EventEmitter } from "node:events";
import type { WebSocket } from "ws";
import { describe, expect, it, vi } from "vitest";
import { base64ToPcm, pcmToBase64 } from "../audio.js";
import { maskPhone, missing, setting } from "../config.js";
import { silentLog } from "../log.js";
import type { LegEvent, LegRef } from "../telephony.js";
import { ExotelAdapter, indianNumber, legEventFromStatus } from "./adapter.js";
import { parseInbound } from "./protocol.js";

const ENV = {
  EXOTEL_SID: "acme1",
  EXOTEL_API_KEY: "k-123",
  EXOTEL_API_TOKEN: "t-456",
  EXOTEL_SUBDOMAIN: "api.in.exotel.com",
  EXOPHONE: "08012345678",
  EXOTEL_APP_ID: "999",
  PUBLIC_HOST: "https://abc.trycloudflare.com/",
  WEBHOOK_SECRET: "s3cret",
};

function dialFetch(sid = "CA123") {
  return vi.fn(async () => new Response(JSON.stringify({ Call: { Sid: sid, Status: "in-progress" } }), { status: 200 }));
}

class FakeSocket extends EventEmitter {
  readyState = 1;
  sent: string[] = [];
  send(message: string) { this.sent.push(message); }
  close() { this.emit("close"); }
  receive(message: object) { this.emit("message", Buffer.from(JSON.stringify(message)), false); }
}

describe("settings", () => {
  it("treat empty values and your_ placeholders as not set", () => {
    expect(setting("A", { A: " your_key " })).toBeUndefined();
    expect(setting("A", { A: "" })).toBeUndefined();
    expect(setting("A", { A: "real" })).toBe("real");
    expect(missing(["A", "B"], { A: "x" })).toEqual(["B"]);
  });

  it("mask phone numbers to the last 4 digits", () => {
    expect(maskPhone("+91 98765 43210")).toBe("…3210");
    expect(maskPhone(undefined)).toBe("?");
  });
});

describe("Exotel messages", () => {
  it("parse the documented start, media, dtmf, mark and stop events", () => {
    expect(parseInbound(JSON.stringify({
      event: "start", sequence_number: 1, stream_sid: "S1",
      start: { stream_sid: "S1", call_sid: "CA1", account_sid: "A", from: "1", to: "2", custom_parameters: { session: "x" }, media_format: { encoding: "raw/slin", sample_rate: "8000", bit_rate: "128kbps" } },
    }))).toEqual({ event: "start", streamSid: "S1", callSid: "CA1", from: "1", to: "2", customParameters: { session: "x" }, sampleRate: 8000 });
    expect(parseInbound(JSON.stringify({ event: "media", stream_sid: "S1", media: { chunk: 2, timestamp: "10", payload: "AAA=" } })))
      .toEqual({ event: "media", streamSid: "S1", payload: "AAA=", chunk: 2, timestampMs: 10 });
    expect(parseInbound(JSON.stringify({ event: "dtmf", stream_sid: "S1", dtmf: { duration: "100", digit: 1 } }))).toEqual({ event: "dtmf", digit: "1" });
    expect(parseInbound(JSON.stringify({ event: "mark", stream_sid: "S1", mark: { name: "m" } }))).toEqual({ event: "mark", name: "m" });
    expect(parseInbound(JSON.stringify({ event: "stop", stop: { reason: "callended" } }))).toEqual({ event: "stop", reason: "callended" });
    expect(parseInbound("not json")).toBeNull();
    expect(parseInbound(JSON.stringify({ event: "media", media: {} }))).toBeNull();
  });

  it("dial Indian numbers with +91", () => {
    expect(indianNumber("9630632505")).toBe("+919630632505");
    expect(indianNumber("09630632505")).toBe("+919630632505");
    expect(indianNumber("919630632505")).toBe("+919630632505");
    expect(indianNumber("+91 96306 32505")).toBe("+919630632505");
    expect(indianNumber("+14155550100")).toBe("+14155550100");
  });

  it("map status callbacks to leg events", () => {
    expect(legEventFromStatus("in-progress", "answered")).toBe("answered");
    expect(legEventFromStatus("completed", "terminal")).toBe("ended");
    expect(legEventFromStatus("no-answer", "terminal")).toBe("no_answer");
    expect(legEventFromStatus("busy", undefined)).toBe("busy");
    expect(legEventFromStatus("failed", "terminal")).toBe("failed");
    expect(legEventFromStatus("queued", undefined)).toBeNull();
  });
});

describe("ExotelAdapter", () => {
  it("refuses to dial without keys, naming what is missing", async () => {
    const adapter = new ExotelAdapter(silentLog, {}, dialFetch());
    await expect(adapter.dial("+919876543210", "seller", "s1")).rejects.toMatchObject({ names: expect.arrayContaining(["EXOTEL_SID", "WEBHOOK_SECRET"]) });
  });

  it("dials into our flow with basic auth and a token-protected status callback", async () => {
    const fetchImpl = dialFetch();
    const adapter = new ExotelAdapter(silentLog, ENV, fetchImpl);
    expect(await adapter.dial("+919876543210", "seller", "s1")).toEqual({ callId: "CA123" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.in.exotel.com/v1/Accounts/acme1/Calls/connect.json");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from("k-123:t-456").toString("base64")}`);
    const body = init.body as URLSearchParams;
    expect(body.get("From")).toBe("+919876543210");
    expect(body.get("CallerId")).toBe("08012345678");
    expect(body.get("Url")).toBe("http://my.exotel.com/acme1/exoml/start_voice/999");
    expect(body.get("StatusCallback")).toBe("https://abc.trycloudflare.com/exotel/status?token=s3cret");
    expect(body.get("CustomField")).toBe("s1:seller");
    expect(adapter.legOf("CA123")).toEqual({ sessionId: "s1", leg: "seller" });
  });

  it("reports Exotel's refusal without the key", async () => {
    const adapter = new ExotelAdapter(silentLog, ENV, vi.fn(async () => new Response(JSON.stringify({ RestException: { Message: "not whitelisted" } }), { status: 403 })));
    await expect(adapter.dial("+919876543210", "buyer", "s1")).rejects.toMatchObject({ code: "DIAL_REJECTED", status: 403 });
  });

  it("answers the voicebot-url request with this call's wss address", async () => {
    const adapter = new ExotelAdapter(silentLog, ENV, dialFetch("CA9"));
    await adapter.dial("+919876543210", "buyer", "s7");
    expect(adapter.voicebotUrl(new URLSearchParams({ CallSid: "CA9" }))).toEqual({ url: "wss://abc.trycloudflare.com/media/s3cret?session=s7&leg=buyer" });
    // An unknown CallSid falls back to the only leg still waiting for audio.
    expect(adapter.voicebotUrl(new URLSearchParams({ CallSid: "other" }))?.url).toContain("session=s7");
  });

  it("refuses an unknown CallSid when it cannot tell which leg it is", async () => {
    const adapter = new ExotelAdapter(silentLog, ENV, vi.fn(async () => new Response(JSON.stringify({ Call: { Sid: `CA${Math.random()}` } }))));
    await adapter.dial("+919876543210", "seller", "a");
    await adapter.dial("+919876543211", "buyer", "a");
    expect(adapter.voicebotUrl(new URLSearchParams({ CallSid: "nope" }))).toBeNull();
  });

  it("streams audio both ways in Exotel's framing, and reports marks, dtmf and the end", async () => {
    const adapter = new ExotelAdapter(silentLog, ENV, dialFetch("CA5"));
    await adapter.dial("+919876543210", "seller", "s5");
    const events: LegEvent[] = [];
    const audio: number[][] = [];
    const marks: string[] = [];
    const digits: string[] = [];
    adapter.onLegEvent((_r, e) => events.push(e));
    adapter.onAudio((_r, pcm) => audio.push([...pcm]));
    adapter.onMark((_r, name) => marks.push(name));
    adapter.onDtmf((_r, d) => digits.push(d));

    const socket = new FakeSocket();
    expect(adapter.attachSocket(socket as unknown as WebSocket, "s5", "seller")).toBe(true);
    socket.receive({ event: "connected" });
    socket.receive({ event: "start", stream_sid: "ST", start: { call_sid: "CA5", media_format: { sample_rate: "8000" } } });
    socket.receive({ event: "media", stream_sid: "ST", media: { payload: pcmToBase64(Int16Array.from([5, -5])) } });
    socket.receive({ event: "dtmf", dtmf: { digit: "1" } });

    const ref: LegRef = { sessionId: "s5", leg: "seller" };
    adapter.sendAudio(ref, new Int16Array(100).fill(3));
    expect(socket.sent).toEqual([]); // held until a full chunk or a mark
    adapter.sendMark(ref, "done");
    const [media, mark] = socket.sent.map((s) => JSON.parse(s));
    expect(media.event).toBe("media");
    expect(media.stream_sid).toBe("ST");
    expect(base64ToPcm(media.media.payload).length).toBe(1600);
    expect(mark).toEqual({ event: "mark", stream_sid: "ST", mark: { name: "done" } });
    adapter.clear(ref);
    expect(JSON.parse(socket.sent[2])).toEqual({ event: "clear", stream_sid: "ST" });

    socket.receive({ event: "mark", mark: { name: "done" } });
    socket.close();
    expect(events).toEqual(["connected", "ended"]);
    expect(audio).toEqual([[5, -5]]);
    expect(marks).toEqual(["done"]);
    expect(digits).toEqual(["1"]);
  });

  it("turns status callbacks into one end event per leg", async () => {
    const adapter = new ExotelAdapter(silentLog, ENV, dialFetch("CA6"));
    await adapter.dial("+919876543210", "buyer", "s6");
    const events: LegEvent[] = [];
    adapter.onLegEvent((_r, e) => events.push(e));
    adapter.statusCallback({ CallSid: "CA6", EventType: "answered", Status: "in-progress" });
    adapter.statusCallback({ CallSid: "CA6", EventType: "terminal", Status: "no-answer" });
    adapter.statusCallback({ CallSid: "CA6", EventType: "terminal", Status: "completed" });
    adapter.statusCallback({ CallSid: "unknown", Status: "busy" });
    expect(events).toEqual(["answered", "no_answer"]);
  });
});

describe("audio sockets Exotel opens in other ways", () => {
  async function dialled() {
    const adapter = new ExotelAdapter(silentLog, ENV, dialFetch("CA77"));
    await adapter.dial("+919876543210", "seller", "s9");
    const events: LegEvent[] = [];
    adapter.onLegEvent((_r, e) => events.push(e));
    return { adapter, events };
  }

  it("matches a socket without session details to its call by Exotel's call id", async () => {
    const { adapter, events } = await dialled();
    const socket = new FakeSocket();
    expect(adapter.attachSocket(socket as unknown as WebSocket, "", "")).toBe(true);
    socket.receive({ event: "connected" });
    socket.receive({ event: "start", stream_sid: "ST", start: { call_sid: "CA77" } });
    expect(events).toEqual(["connected"]);
    adapter.sendAudio({ sessionId: "s9", leg: "seller" }, new Int16Array(10));
    adapter.sendMark({ sessionId: "s9", leg: "seller" }, "m");
    expect(socket.sent.map((s) => JSON.parse(s).event)).toEqual(["media", "mark"]);
  });

  it("or by the custom parameters Exotel passes on", async () => {
    const { adapter, events } = await dialled();
    const socket = new FakeSocket();
    adapter.attachSocket(socket as unknown as WebSocket, "", "");
    socket.receive({ event: "start", stream_sid: "ST", start: { call_sid: "other", custom_parameters: { session: "s9", leg: "seller" } } });
    expect(events).toEqual(["connected"]);
  });

  it("closes a socket it cannot match, and ignores audio before the match", async () => {
    const { adapter, events } = await dialled();
    const socket = new FakeSocket();
    let closed = false;
    socket.close = () => { closed = true; };
    adapter.attachSocket(socket as unknown as WebSocket, "", "");
    socket.receive({ event: "media", media: { payload: "AAA=" } });
    socket.receive({ event: "start", stream_sid: "ST", start: { call_sid: "nobody" } });
    expect(closed).toBe(true);
    expect(events).toEqual([]);
  });
});
