// Twilio's WhatsApp sandbox (12 Dec): sending, the request signature, and the buyer's text reply.
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { silentLog } from "../log.js";
import { createCallServer } from "../server.js";
import { replyKind } from "../deals/replies.js";
import { messengerFromEnv } from "./messenger.js";
import { twilioAddress, TwilioWhatsApp, validTwilioSignature } from "./twilio.js";

const CONFIG = { accountSid: "ACtest", authToken: "test-token", from: "+14155238886" };

describe("Twilio WhatsApp", () => {
  it("sends text and a PDF by link from the sandbox number; a PDF needs a link", async () => {
    const calls: { url: string; auth: string; body: URLSearchParams }[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, auth: String((init.headers as Record<string, string>).Authorization), body: init.body as URLSearchParams });
      return new Response(JSON.stringify({ sid: `SM${calls.length}` }), { status: 201 });
    }) as unknown as typeof fetch;
    const twilio = new TwilioWhatsApp(CONFIG, silentLog, fake);
    expect(await twilio.sendText("98000 00002", "নমস্কার")).toEqual({ ok: true, messageId: "SM1" });
    expect(await twilio.sendPdf("9800000002", Buffer.from(""), "PI-1.pdf", "Bill", "https://x.supabase.co/sign/PI-1.pdf?token=t")).toEqual({ ok: true, messageId: "SM2" });
    expect(await twilio.sendPdf("9800000002", Buffer.from(""), "PI-1.pdf", "Bill")).toEqual({ ok: false, error: "NO_MEDIA_URL" });
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe("https://api.twilio.com/2010-04-01/Accounts/ACtest/Messages.json");
    expect(calls[0].auth).toBe(`Basic ${Buffer.from("ACtest:test-token").toString("base64")}`);
    expect(Object.fromEntries(calls[0].body)).toEqual({ From: "whatsapp:+14155238886", To: "whatsapp:+919800000002", Body: "নমস্কার" });
    expect(calls[1].body.get("MediaUrl")).toMatch(/PI-1\.pdf/);
    expect(twilioAddress("whatsapp:+919800000002")).toBe("whatsapp:+919800000002");
  });

  it("reports a refusal (e.g. the buyer has not joined the sandbox) without throwing", async () => {
    const fake = (async () => new Response(JSON.stringify({ code: 63015, message: "not joined" }), { status: 400 })) as unknown as typeof fetch;
    expect(await new TwilioWhatsApp(CONFIG, silentLog, fake).sendText("9800000002", "x")).toEqual({ ok: false, error: "TWILIO_400_63015" });
  });

  it("checks the request signature with Twilio's published example", () => {
    const url = "https://mycompany.com/myapp.php?foo=1&bar=2";
    const params = { CallSid: "CA1234567890ABCDE", Caller: "+12349013030", Digits: "1234", From: "+12349013030", To: "+18005551212" };
    expect(validTwilioSignature(url, params, "0/KCTR6DLpKmkAf8muzZqo1nDgQ=", "12345")).toBe(true);
    expect(validTwilioSignature(url, { ...params, Digits: "9" }, "0/KCTR6DLpKmkAf8muzZqo1nDgQ=", "12345")).toBe(false);
    expect(validTwilioSignature(url, params, undefined, "12345")).toBe(false);
  });

  it("the provider comes from WHATSAPP_PROVIDER, else whichever is set up", () => {
    const twilio = { TWILIO_ACCOUNT_SID: "AC", TWILIO_AUTH_TOKEN: "t", TWILIO_WHATSAPP_FROM: "+14155238886" };
    const meta = { WHATSAPP_TOKEN: "m", WHATSAPP_PHONE_NUMBER_ID: "1" };
    expect(messengerFromEnv({ ...twilio, ...meta }, silentLog)?.provider).toBe("twilio");
    expect(messengerFromEnv({ ...twilio, ...meta, WHATSAPP_PROVIDER: "meta" }, silentLog)?.provider).toBe("meta");
    expect(messengerFromEnv({ ...meta }, silentLog)?.provider).toBe("meta");
    expect(messengerFromEnv({ ...meta, WHATSAPP_PROVIDER: "twilio" }, silentLog)).toBeNull();
    expect(messengerFromEnv({}, silentLog)).toBeNull();
  });
});

describe("the buyer's text reply", () => {
  it("1 or a yes word confirms; 2 or a no word asks for a change; anything else is unclear", () => {
    for (const yes of ["1", "1.", "haan", "Haan", "হ্যাঁ", "हाँ", "yes", "Confirm", "ok"]) expect(replyKind(yes), yes).toBe("confirm");
    for (const no of ["2", "na", "না", "नहीं", "no", "change", "Change something"]) expect(replyKind(no), no).toBe("change");
    for (const other of ["", "hello", "rate kitna hai?", "12", "haan par 30 din"]) expect(replyKind(other), other).toBeNull();
  });
});

describe("Twilio webhook route", () => {
  const running: { close(): void }[] = [];
  afterEach(() => running.splice(0).forEach((s) => s.close()));
  const ENV = { TWILIO_ACCOUNT_SID: "AC", TWILIO_AUTH_TOKEN: "test-token", TWILIO_WHATSAPP_FROM: "+14155238886", PUBLIC_HOST: "setu.example.com" };

  it("takes only posts signed for the public URL, and answers Twilio with an empty reply", async () => {
    const { server } = createCallServer(silentLog, ENV, undefined, { db: null, whatsapp: null });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    running.push(server);
    const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}/whatsapp/twilio`;
    const fields = { From: "whatsapp:+919800000002", Body: "1", MessageSid: "SMabc" };
    const body = new URLSearchParams(fields).toString();
    const sign = (url: string) => createHmac("sha1", "test-token").update(url + Object.keys(fields).sort().map((k) => k + fields[k as keyof typeof fields]).join("")).digest("base64");
    const post = (signature?: string) => fetch(local, { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded", ...(signature ? { "x-twilio-signature": signature } : {}) } });
    expect((await post()).status).toBe(401);
    expect((await post(sign("https://other.example.com/whatsapp/twilio"))).status).toBe(401);
    const ok = await post(sign("https://setu.example.com/whatsapp/twilio"));
    expect([ok.status, await ok.text()]).toEqual([200, "<Response></Response>"]);
  });
});
