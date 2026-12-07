// Sends a PDF on WhatsApp with the Cloud API: upload the file to the phone number's media,
// then send a document message that refers to it. developers.facebook.com, business-messaging
// whatsapp: media upload and document messages (read 7 Dec 2026; pages show Graph v26.0).
//
// WhatsApp only allows a free-form message to someone who has written to the business number
// in the last 24 hours. Outside that window it must be an approved template: set
// WHATSAPP_TEMPLATE (a template with a document header) and it is used instead.

import { maskPhone, setting } from "../config.js";
import type { Log } from "../log.js";

export interface WhatsAppConfig {
  token: string;
  phoneNumberId: string;
  version: string;
  template?: { name: string; language: string };
}

export function whatsAppConfig(env: NodeJS.ProcessEnv = process.env): WhatsAppConfig | null {
  const token = setting("WHATSAPP_TOKEN", env);
  const phoneNumberId = setting("WHATSAPP_PHONE_NUMBER_ID", env);
  if (!token || !phoneNumberId) return null;
  const template = setting("WHATSAPP_TEMPLATE", env);
  return {
    token,
    phoneNumberId,
    version: setting("WHATSAPP_API_VERSION", env) ?? "v26.0",
    ...(template ? { template: { name: template, language: setting("WHATSAPP_TEMPLATE_LANGUAGE", env) ?? "en" } } : {}),
  };
}

export type SendResult = { ok: true; messageId: string } | { ok: false; error: string };

/** WhatsApp wants the number with country code and no "+". Indian 10-digit numbers get 91. */
export function waNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length === 10 ? `91${digits}` : digits;
}

export class WhatsApp {
  constructor(private readonly config: WhatsAppConfig, private readonly log: Log, private readonly fetchImpl: typeof fetch = fetch) {}

  private url(path: string) {
    return `https://graph.facebook.com/${this.config.version}/${this.config.phoneNumberId}/${path}`;
  }

  async upload(pdf: Buffer, filename: string): Promise<string> {
    const form = new FormData();
    form.set("messaging_product", "whatsapp");
    form.set("type", "application/pdf");
    form.set("file", new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), filename);
    const response = await this.fetchImpl(this.url("media"), {
      method: "POST",
      headers: { Authorization: `Bearer ${this.config.token}` },
      body: form,
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await response.json().catch(() => null)) as { id?: string; error?: { code?: number; message?: string } } | null;
    if (!response.ok || !json?.id) throw new Error(`WA_UPLOAD_${response.status}${json?.error?.code ? `_${json.error.code}` : ""}`);
    return json.id;
  }

  /** The body of the send request: a template with a document header, or a plain document. */
  messageBody(to: string, mediaId: string, filename: string, caption: string) {
    const document = { id: mediaId, filename };
    if (this.config.template) {
      return {
        messaging_product: "whatsapp",
        to: waNumber(to),
        type: "template",
        template: {
          name: this.config.template.name,
          language: { code: this.config.template.language },
          components: [{ type: "header", parameters: [{ type: "document", document }] }],
        },
      };
    }
    return { messaging_product: "whatsapp", recipient_type: "individual", to: waNumber(to), type: "document", document: { ...document, caption } };
  }

  async sendPdf(to: string, pdf: Buffer, filename: string, caption: string): Promise<SendResult> {
    try {
      const mediaId = await this.upload(pdf, filename);
      const response = await this.fetchImpl(this.url("messages"), {
        method: "POST",
        headers: { Authorization: `Bearer ${this.config.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(this.messageBody(to, mediaId, filename, caption)),
        signal: AbortSignal.timeout(15_000),
      });
      const json = (await response.json().catch(() => null)) as { messages?: { id: string }[]; error?: { code?: number; message?: string } } | null;
      if (!response.ok || !json?.messages?.[0]) {
        const code = json?.error?.code;
        // 131047: more than 24 hours since they wrote to us; a template is needed.
        const hint = code === 131047 ? " (outside the 24-hour window: set WHATSAPP_TEMPLATE)" : "";
        this.log.warn("whatsapp send failed", { to: maskPhone(to), status: response.status, code, detail: `${json?.error?.message ?? ""}${hint}` });
        return { ok: false, error: `WA_SEND_${response.status}${code ? `_${code}` : ""}` };
      }
      this.log.info("whatsapp sent", { to: maskPhone(to), filename });
      return { ok: true, messageId: json.messages[0].id };
    } catch (error) {
      this.log.warn("whatsapp failed", { to: maskPhone(to), error: String((error as Error).message ?? error) });
      return { ok: false, error: String((error as Error).message ?? "WA_FAILED") };
    }
  }
}
