// Twilio's WhatsApp (sandbox for the finale): text and PDF by link, and the buyer's reply in
// text. Messages API: POST /2010-04-01/Accounts/{sid}/Messages.json, form fields From, To,
// Body, MediaUrl (twilio.com/docs/whatsapp/api, read 12 Dec 2026). Incoming messages are
// signed: X-Twilio-Signature = base64(HMAC-SHA1(auth token, URL + each POST field's name and
// value, sorted by name)) (twilio.com/docs/usage/security).

import { createHmac, timingSafeEqual } from "node:crypto";
import { maskPhone, setting } from "../config.js";
import type { Log } from "../log.js";
import { waNumber, type SendResult } from "../quotation/whatsapp.js";
import type { Messenger } from "./messenger.js";

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
  /** The sandbox's number, e.g. +14155238886 (with or without "whatsapp:"). */
  from: string;
}

export function twilioConfig(env: NodeJS.ProcessEnv): TwilioConfig | null {
  const accountSid = setting("TWILIO_ACCOUNT_SID", env);
  const authToken = setting("TWILIO_AUTH_TOKEN", env);
  const from = setting("TWILIO_WHATSAPP_FROM", env);
  return accountSid && authToken && from ? { accountSid, authToken, from } : null;
}

/** "whatsapp:+919800000001" for any way the number was written. */
export const twilioAddress = (phone: string) => `whatsapp:+${waNumber(phone.replace(/^whatsapp:/, ""))}`;

export class TwilioWhatsApp implements Messenger {
  readonly provider = "twilio" as const;
  constructor(private readonly config: TwilioConfig, private readonly log: Log, private readonly fetchImpl: typeof fetch = fetch) {}

  sendText(to: string, text: string): Promise<SendResult> {
    return this.send(to, { Body: text.slice(0, 1600) }, "text");
  }

  /** The sandbox has no buttons: the text itself says "Reply 1 … 2 …". */
  sendChoice(to: string, text: string): Promise<SendResult> {
    return this.send(to, { Body: text.slice(0, 1600) }, "summary");
  }

  sendPdf(to: string, _pdf: Buffer, _filename: string, caption: string, mediaUrl?: string): Promise<SendResult> {
    if (!mediaUrl) return Promise.resolve({ ok: false, error: "NO_MEDIA_URL" });
    return this.send(to, { Body: caption.slice(0, 1600), MediaUrl: mediaUrl }, "pdf");
  }

  private async send(to: string, fields: Record<string, string>, what: string): Promise<SendResult> {
    const body = new URLSearchParams({ From: twilioAddress(this.config.from), To: twilioAddress(to), ...fields });
    try {
      const response = await this.fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(this.config.accountSid)}/Messages.json`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${this.config.accountSid}:${this.config.authToken}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
        signal: AbortSignal.timeout(15_000),
      });
      const json = (await response.json().catch(() => null)) as { sid?: string; code?: number; message?: string } | null;
      if (!response.ok || !json?.sid) {
        // 63015/63016: the person has not joined the sandbox, or is outside the 24-hour window.
        this.log.warn("twilio send failed", { to: maskPhone(to), what, status: response.status, code: json?.code, detail: json?.message ?? "" });
        return { ok: false, error: `TWILIO_${response.status}${json?.code ? `_${json.code}` : ""}` };
      }
      this.log.info("twilio sent", { to: maskPhone(to), what });
      return { ok: true, messageId: json.sid };
    } catch (error) {
      this.log.warn("twilio failed", { to: maskPhone(to), what, error: String((error as Error).message ?? error) });
      return { ok: false, error: "TWILIO_FAILED" };
    }
  }
}

/** Checks X-Twilio-Signature for a form POST to `url` (the exact public URL Twilio called). */
export function validTwilioSignature(url: string, fields: Record<string, string>, header: string | undefined, authToken: string): boolean {
  if (!header) return false;
  const data = url + Object.keys(fields).sort().map((key) => key + fields[key]).join("");
  const expected = createHmac("sha1", authToken).update(data, "utf8").digest();
  const given = Buffer.from(header, "base64");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
