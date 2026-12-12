// WhatsApp behind one interface (12 Dec): Meta's Cloud API needs a registered business, so the
// finale uses Twilio's WhatsApp sandbox. WHATSAPP_PROVIDER=twilio|meta picks one; unset, the one
// whose keys are set is used (if both are, Twilio). Keys stay with their own provider.

import { setting } from "../config.js";
import type { Log } from "../log.js";
import { WhatsApp, whatsAppConfig, type SendResult } from "../quotation/whatsapp.js";
import { TwilioWhatsApp, twilioConfig } from "./twilio.js";

export type { SendResult };

export interface Messenger {
  readonly provider: "meta" | "twilio";
  sendText(to: string, text: string): Promise<SendResult>;
  /**
   * The summary with its two answers. Meta shows them as buttons (their ids come back in the
   * webhook); Twilio's sandbox sends the text alone and the buyer replies 1 or 2.
   */
  sendChoice(to: string, text: string, choices: { id: string; title: string }[]): Promise<SendResult>;
  /**
   * A PDF. Meta uploads the bytes; Twilio fetches it from a public link (`mediaUrl`, a
   * short-lived Supabase link), so without one it cannot send.
   */
  sendPdf(to: string, pdf: Buffer, filename: string, caption: string, mediaUrl?: string): Promise<SendResult>;
}

export function messengerFromEnv(env: NodeJS.ProcessEnv, log: Log): Messenger | null {
  const chosen = setting("WHATSAPP_PROVIDER", env)?.toLowerCase();
  const twilio = twilioConfig(env);
  const meta = whatsAppConfig(env);
  if (chosen === "twilio") return twilio ? new TwilioWhatsApp(twilio, log) : null;
  if (chosen === "meta") return meta ? new WhatsApp(meta, log) : null;
  if (twilio) return new TwilioWhatsApp(twilio, log);
  return meta ? new WhatsApp(meta, log) : null;
}
