import { EventEmitter } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { pcmToBuffer } from "../audio.js";
import { silentLog } from "../log.js";
import { createCallServer } from "../server.js";
import type { LegEvent, LegRef, TelephonyAdapter } from "../telephony.js";
import { BrowserLegs, TelephonyRouter } from "./legs.js";

class FakeSocket extends EventEmitter {
  readyState = 1;
  sent: (string | Buffer)[] = [];
  closed = false;
  send(data: string | Buffer) { this.sent.push(data); }
  close() { this.closed = true; this.emit("close"); }
  json() { return this.sent.filter((d): d is string => typeof d === "string").map((d) => JSON.parse(d)); }
}

const asWs = (s: FakeSocket) => s as unknown as import("ws").WebSocket;

describe("BrowserLegs", () => {
  it("joins once with its token, then carries audio, marks and taps", async () => {
    const legs = new BrowserLegs(silentLog);
    const events: LegEvent[] = [];
    const audio: number[][] = [];
    const marks: string[] = [];
    const keys: string[] = [];
    legs.onLegEvent((_r, e) => events.push(e));
    legs.onAudio((_r, pcm) => audio.push([...pcm]));
    legs.onMark((_r, m) => marks.push(m));
    legs.onDtmf((_r, d) => keys.push(d));
    const token = legs.register("s1");
    await legs.dial("", "seller", "s1");
    expect(events).toEqual([]); // nothing rings: it waits for the browser

    const socket = new FakeSocket();
    expect(legs.attach(asWs(socket), token)).toBe(true);
    expect(legs.attach(asWs(new FakeSocket()), token)).toBe(false); // single use
    expect(socket.json()[0]).toEqual({ type: "ready" });
    expect(events).toEqual(["connected"]);

    socket.emit("message", pcmToBuffer(Int16Array.from([7, -7])), true);
    socket.emit("message", Buffer.from(JSON.stringify({ type: "played", name: "m1" })), false);
    socket.emit("message", Buffer.from(JSON.stringify({ type: "key", digit: "1" })), false);
    socket.emit("message", Buffer.from(JSON.stringify({ type: "key", digit: "11" })), false);
    expect(audio).toEqual([[7, -7]]);
    expect(marks).toEqual(["m1"]);
    expect(keys).toEqual(["1"]);

    const ref: LegRef = { sessionId: "s1", leg: "seller" };
    legs.sendAudio(ref, Int16Array.from([1, 2]));
    legs.sendMark(ref, "m2");
    legs.notify("s1", { type: "phase", phase: "listening", open: true });
    expect(Buffer.isBuffer(socket.sent[1])).toBe(true);
    expect(socket.json().slice(1)).toEqual([{ type: "mark", name: "m2" }, { type: "phase", phase: "listening", open: true }]);

    socket.emit("message", Buffer.from(JSON.stringify({ type: "hangup" })), false);
    expect(socket.closed).toBe(true);
    expect(events).toEqual(["connected", "ended"]);
  });

  it("refuses unknown tokens, and a browser that never joins counts as no answer", async () => {
    const legs = new BrowserLegs(silentLog, 20);
    const events: LegEvent[] = [];
    legs.onLegEvent((_r, e) => events.push(e));
    const token = legs.register("s2");
    expect(legs.attach(asWs(new FakeSocket()), "nope")).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(events).toEqual(["no_answer"]);
    expect(legs.attach(asWs(new FakeSocket()), token)).toBe(false); // expired
  });

  it("the router sends an app call's seller to the browser and everything else to the phone", async () => {
    const used: string[] = [];
    const phone = {
      dial: async (_to: string, leg: string) => (used.push(`phone:${leg}`), { callId: "CA" }),
      onAudio() {}, onDtmf() {}, onLegEvent() {}, onMark() {},
      sendAudio: (ref: LegRef) => used.push(`phone-audio:${ref.leg}`),
      sendMark() {}, clear() {}, hangup: async () => {},
    } satisfies TelephonyAdapter;
    const legs = new BrowserLegs(silentLog);
    const router = new TelephonyRouter(phone, legs);
    legs.register("app");
    await router.dial("", "seller", "app");
    await router.dial("+919800000002", "buyer", "app");
    await router.dial("+919800000001", "seller", "phone-call");
    router.sendAudio({ sessionId: "app", leg: "buyer" }, new Int16Array(1));
    expect(used).toEqual(["phone:buyer", "phone:seller", "phone-audio:buyer"]);
  });
});

describe("an app call, end to end with a fake Exotel for the buyer", () => {
  const running: { close: () => void }[] = [];
  afterEach(() => running.splice(0).forEach((s) => s.close()));
  const env = { EXOTEL_SID: "a", EXOTEL_API_KEY: "k", EXOTEL_API_TOKEN: "t", EXOTEL_SUBDOMAIN: "api.exotel.com", EXOPHONE: "080", EXOTEL_APP_ID: "1", PUBLIC_HOST: "x.example", WEBHOOK_SECRET: "tok" };

  it("needs no seller phone, phones only the buyer, and the seller hears Setu in her browser", async () => {
    const { ExotelAdapter } = await import("../exotel/adapter.js");
    const dialled: string[] = [];
    const phone = new ExotelAdapter(silentLog, env, async (_url, init) => {
      dialled.push(String(new URLSearchParams(String(init?.body)).get("From")));
      return new Response(JSON.stringify({ Call: { Sid: "CA-buyer" } }));
    });
    const spoken: string[] = [];
    const speech = {
      listen: () => ({ send() {}, close() {} }),
      voice: () => ({ speak: async () => {}, close() {} }),
      phrase: async (text: string) => (spoken.push(text), Buffer.alloc(640, 1)),
    };
    const { server } = createCallServer(silentLog, env, phone, { speech, interpreter: { extract: async () => { throw new Error("unused"); } }, db: null, whatsapp: null });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    running.push(server);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const res = await fetch(`${base}/calls/start`, {
      method: "POST",
      headers: { "x-webhook-secret": "tok" },
      body: JSON.stringify({ mode: "app", seller: { name: "Soumya", language: "hi-IN" }, buyer: { name: "Ram", phone: "9630632505", language: "bn-IN" } }),
    });
    const body = (await res.json()) as { mode: string; join: string };
    expect(body.mode).toBe("app");
    expect(body.join).toMatch(/^wss:\/\/x\.example\/browser\/[0-9a-f]{48}$/);
    expect(dialled).toEqual([]); // nothing rings until the seller's browser joins

    const messages: unknown[] = [];
    let audioBytes = 0;
    const ws = new WebSocket(body.join.replace("wss://x.example", base.replace("http", "ws")));
    ws.on("message", (data, isBinary) => {
      if (isBinary) audioBytes += (data as Buffer).length;
      else messages.push(JSON.parse(data.toString()));
    });
    await new Promise((resolve) => ws.on("open", resolve));
    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(messages[0]).toEqual({ type: "ready" });
    expect(messages).toContainEqual({ type: "phase", phase: "dialing_buyer", open: false });
    expect(dialled).toEqual(["+919630632505"]); // only the buyer is phoned
    expect(spoken[0]).toMatch(/Ram जी को कॉल लगा रहे हैं/);
    expect(audioBytes).toBeGreaterThan(0); // the greeting reached the browser
    const mark = messages.find((m) => (m as { type: string }).type === "mark") as { name: string };
    expect(mark.name).toMatch(/^seller-callingBuyer/);

    // The same join link cannot be used twice.
    const second = await new Promise<number>((resolve) => {
      const again = new WebSocket(body.join.replace("wss://x.example", base.replace("http", "ws")));
      again.on("close", (code) => resolve(code));
    });
    expect(second).toBe(1008);
    ws.close();
  });
});
