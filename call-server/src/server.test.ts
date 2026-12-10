import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { silentLog } from "./log.js";
import { createCallServer, parseFields, sameSecret } from "./server.js";

const running: { close: () => void }[] = [];
afterEach(() => running.splice(0).forEach((s) => s.close()));

async function start(env: NodeJS.ProcessEnv) {
  const { server } = createCallServer(silentLog, env);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  running.push(server);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe("call server", () => {
  it("starts with no keys and says what is missing, by name only", async () => {
    const base = await start({});
    const health = (await (await fetch(`${base}/health`)).json()) as { ok: boolean; missing: Record<string, string[]> };
    expect(health.ok).toBe(true);
    expect(health.missing.exotel).toContain("EXOTEL_API_KEY");
    expect(health.missing.sarvam).toEqual(["SARVAM_API_KEY"]);
    const call = await fetch(`${base}/test/call`, { method: "POST", body: "{}" });
    expect(call.status).toBe(503);
    expect(await call.json()).toEqual({ error: "KEY_NOT_SET", missing: ["WEBHOOK_SECRET"] });
  });

  it("refuses Exotel routes and the media socket without the token", async () => {
    const base = await start({ WEBHOOK_SECRET: "tok", PUBLIC_HOST: "x.example" });
    expect((await fetch(`${base}/exotel/voicebot-url?CallSid=x`)).status).toBe(403);
    expect((await fetch(`${base}/exotel/voicebot-url?CallSid=x&token=wrong`)).status).toBe(403);
    expect((await fetch(`${base}/exotel/voicebot-url?CallSid=x&token=tok`)).status).toBe(404);
    expect((await fetch(`${base}/exotel/status?token=tok`, { method: "POST", body: "CallSid=x&Status=completed" })).status).toBe(200);
    const refused = await new Promise<string>((resolve) => {
      const ws = new WebSocket(`${base.replace("http", "ws")}/media?session=a&leg=seller&token=wrong`);
      ws.on("unexpected-response", (_q, res) => resolve(String(res.statusCode)));
      ws.on("open", () => resolve("open"));
      ws.on("error", () => resolve("error"));
    });
    expect(refused).toBe("403");
  });

  it("names missing Exotel settings when a test call is attempted", async () => {
    const base = await start({ WEBHOOK_SECRET: "tok" });
    const res = await fetch(`${base}/test/call`, { method: "POST", headers: { "x-webhook-secret": "tok" }, body: JSON.stringify({ to: "+919876543210" }) });
    expect(res.status).toBe(503);
    expect(((await res.json()) as { missing: string[] }).missing).toContain("EXOTEL_SID");
  });

  it("compares secrets exactly", () => {
    expect(sameSecret("a", "a")).toBe(true);
    expect(sameSecret("a", "ab")).toBe(false);
    expect(sameSecret(null, "a")).toBe(false);
    expect(sameSecret("a", undefined)).toBe(false);
  });

  it("reads status callbacks as JSON, form or multipart", () => {
    expect(parseFields('{"CallSid":"C","Status":"busy"}', "application/json")).toEqual({ CallSid: "C", Status: "busy" });
    expect(parseFields("CallSid=C&Status=busy", "application/x-www-form-urlencoded")).toEqual({ CallSid: "C", Status: "busy" });
    const multipart = '--b\r\nContent-Disposition: form-data; name="CallSid"\r\n\r\nC\r\n--b\r\nContent-Disposition: form-data; name="Status"\r\n\r\nbusy\r\n--b--\r\n';
    expect(parseFields(multipart, "multipart/form-data; boundary=b")).toEqual({ CallSid: "C", Status: "busy" });
  });
});

describe("echo call, end to end with a fake Exotel", () => {
  it("plays your speech back after you stop, framed for Exotel, then marks it", async () => {
    const { ExotelAdapter } = await import("./exotel/adapter.js");
    const { pcmToBase64, tone, base64ToPcm, FRAME_BYTES } = await import("./audio.js");
    const env = { EXOTEL_SID: "a", EXOTEL_API_KEY: "k", EXOTEL_API_TOKEN: "t", EXOTEL_SUBDOMAIN: "api.exotel.com", EXOPHONE: "080", EXOTEL_APP_ID: "1", PUBLIC_HOST: "x.example", WEBHOOK_SECRET: "tok" };
    const phone = new ExotelAdapter(silentLog, env, async () => new Response(JSON.stringify({ Call: { Sid: "CA1" } })));
    const { server } = createCallServer(silentLog, env, phone);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    running.push(server);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const res = await fetch(`${base}/test/call`, { method: "POST", headers: { "x-webhook-secret": "tok" }, body: JSON.stringify({ to: "+919876543210", mode: "echo" }) });
    const { sessionId } = (await res.json()) as { sessionId: string };
    const { url } = (await (await fetch(`${base}/exotel/voicebot-url?token=tok&CallSid=CA1`)).json()) as { url: string };
    expect(url).toBe(`wss://x.example/media/tok?session=${sessionId}&leg=seller`);

    const ws = new WebSocket(url.replace("wss://x.example", base.replace("http", "ws")));
    const received: { event: string; media?: { payload: string }; mark?: { name: string } }[] = [];
    ws.on("message", (data) => received.push(JSON.parse(data.toString())));
    await new Promise((resolve) => ws.on("open", resolve));
    ws.send(JSON.stringify({ event: "connected" }));
    ws.send(JSON.stringify({ event: "start", stream_sid: "ST", start: { call_sid: "CA1", media_format: { sample_rate: "8000" } } }));
    // 1 s of "speech" then 1 s of quiet, in 100 ms chunks like a phone line.
    const speech = tone(1000, 300, 0.3);
    const quiet = new Int16Array(8000);
    for (const pcm of [speech, quiet]) for (let at = 0; at < pcm.length; at += 800) ws.send(JSON.stringify({ event: "media", stream_sid: "ST", media: { payload: pcmToBase64(pcm.subarray(at, at + 800)) } }));
    await new Promise((resolve) => setTimeout(resolve, 200));

    const media = received.filter((m) => m.event === "media");
    expect(media.length).toBeGreaterThan(0);
    for (const m of media) expect(Buffer.from(m.media!.payload, "base64").length % FRAME_BYTES).toBe(0);
    const samples = media.reduce((n, m) => n + base64ToPcm(m.media!.payload).length, 0);
    expect(samples).toBeGreaterThanOrEqual(8000); // at least the second of speech
    expect(received.at(-1)).toMatchObject({ event: "mark", mark: { name: "echo-1" } });
    ws.close();
  });
});

describe("POST /calls/start", () => {
  const env = { EXOTEL_SID: "a", EXOTEL_API_KEY: "k", EXOTEL_API_TOKEN: "t", EXOTEL_SUBDOMAIN: "api.exotel.com", EXOPHONE: "080", EXOTEL_APP_ID: "1", PUBLIC_HOST: "x.example", WEBHOOK_SECRET: "tok" };
  const body = { seller: { name: "Soumya", phone: "+919800000001", language: "hi-IN" }, buyer: { name: "Abhinav", phone: "+919800000002", language: "bn-IN" } };
  const post = (base: string, payload: unknown) => fetch(`${base}/calls/start`, { method: "POST", headers: { "x-webhook-secret": "tok" }, body: JSON.stringify(payload) });

  it("checks the two people and names missing keys", async () => {
    const base = await start(env);
    expect((await post(base, { ...body, buyer: { name: "A", phone: "12", language: "bn-IN" } })).status).toBe(400);
    expect((await post(base, { ...body, seller: { ...body.seller, language: "fr-FR" } })).status).toBe(400);
    const res = await post(base, body);
    expect(res.status).toBe(503);
    expect(((await res.json()) as { missing: string[] }).missing).toEqual(["SARVAM_API_KEY"]);
    // With Sarvam set, the interpreter's key is named next: the default model's provider.
    const withSarvam = await start({ ...env, SARVAM_API_KEY: "s" });
    const next = await post(withSarvam, body);
    expect(next.status).toBe(503);
    expect(((await next.json()) as { missing: string[] }).missing).toEqual(["GEMINI_API_KEY"]);
    // And a backup from another provider needs that provider's key.
    const backup = await start({ ...env, SARVAM_API_KEY: "s", GEMINI_API_KEY: "g", INTERPRETER_BACKUP_MODEL: "anthropic:claude-haiku-5-5" });
    expect(((await (await post(backup, body)).json()) as { missing: string[] }).missing).toEqual(["ANTHROPIC_API_KEY"]);
  });

  it("rings the seller first and reports the call", async () => {
    const { ExotelAdapter } = await import("./exotel/adapter.js");
    const dialled: string[] = [];
    const phone = new ExotelAdapter(silentLog, env, async (_url, init) => {
      dialled.push(String(new URLSearchParams(String(init?.body)).get("CustomField")));
      return new Response(JSON.stringify({ Call: { Sid: `CA${dialled.length}` } }));
    });
    const speech = { listen: () => ({ send() {}, close() {} }), voice: () => ({ speak: async () => {}, close() {} }), phrase: async () => Buffer.alloc(0) };
    const { server } = createCallServer(silentLog, env, phone, { speech, interpreter: { extract: async () => { throw new Error("unused"); } } });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    running.push(server);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const res = await post(base, body);
    const { id, phase } = (await res.json()) as { id: string; phase: string };
    expect(phase).toBe("dialing_seller");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(dialled).toEqual([`${id}:seller`]);
    const summary = (await (await fetch(`${base}/calls/${id}`, { headers: { "x-webhook-secret": "tok" } })).json()) as { phase: string; seller: { name: string } };
    expect(summary).toMatchObject({ phase: "dialing_seller", seller: { name: "Soumya" } });
    expect((await fetch(`${base}/calls/${id}`)).status).toBe(403);
  });
});

describe("audio socket token", () => {
  it("is read from the path, survives parameters Exotel adds, and still accepts the old form", async () => {
    const { mediaToken } = await import("./server.js");
    const at = (path: string) => mediaToken(new URL(path, "http://local"));
    expect(at("/media/abc123?session=s&leg=seller&CallSid=CA1&From=0999")).toBe("abc123");
    expect(at("/media?token=abc123&session=s")).toBe("abc123");
    expect(at("/media")).toBeNull();
    expect(at("/other/abc123")).toBeNull();
  });

  it("lets a socket in on /media/<token>, with Exotel's parameters added", async () => {
    const base = await start({ WEBHOOK_SECRET: "tok", PUBLIC_HOST: "x.example" });
    const opened = await new Promise<string>((resolve) => {
      const ws = new WebSocket(`${base.replace("http", "ws")}/media/tok?session=a&leg=seller&CallSid=CA1&Direction=outbound-dial`);
      ws.on("unexpected-response", (_q, res) => resolve(String(res.statusCode)));
      // Unknown session: the server lets it in, then closes it as an unknown call.
      ws.on("close", (code) => resolve(`closed ${code}`));
      ws.on("error", () => resolve("error"));
    });
    expect(opened).toBe("closed 1008");
  });
});

describe("the seller's taps (M6.3)", () => {
  it("need the secret, and a running call", async () => {
    const base = await start({ WEBHOOK_SECRET: "tok" });
    expect((await fetch(`${base}/calls/abc123/confirm`, { method: "POST" })).status).toBe(403);
    const confirm = await fetch(`${base}/calls/abc123/confirm`, { method: "POST", headers: { "x-webhook-secret": "tok" } });
    expect(confirm.status).toBe(404);
    expect(await confirm.json()).toEqual({ error: "UNKNOWN_CALL" });
    const skip = await fetch(`${base}/calls/abc123/skip`, { method: "POST", headers: { "x-webhook-secret": "tok" }, body: JSON.stringify({ term: "gst" }) });
    expect(skip.status).toBe(404);
  });
});
