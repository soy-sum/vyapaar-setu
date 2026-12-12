// "Retry" in the app (demo safety, 12 Dec): a summary or bill that did not go out on WhatsApp is
// sent again, exactly as saved (the same text, the same PDF), with the same retries.

import { nextDealStatus } from "@/lib/finale/deal-status";
import type { Db } from "@/lib/finale/db";
import { MESSAGES } from "@/lib/i18n/messages";
import type { Log } from "../log.js";
import type { Messenger, SendResult } from "../messaging/messenger.js";
import { sendWithRetry } from "./retry.js";
import { DealActionError } from "./bill.js";
import { replyId } from "./summary.js";

export async function resendDocument(input: { db: Db; whatsapp: Messenger | null; dealId: string; documentId: string; log: Log }): Promise<{ whatsapp: SendResult | { ok: false; error: string } }> {
  const { db, whatsapp, dealId, documentId, log } = input;
  const doc = await db.document(documentId);
  if (doc.deal_id !== dealId || !doc.recipient) throw new DealActionError("NOT_FOUND");
  if (doc.sent_at) return { whatsapp: { ok: true, messageId: doc.wa_message_id ?? "" } };
  if (!whatsapp) return { whatsapp: { ok: false, error: "WHATSAPP_NOT_SET" } };
  const deal = await db.deal(dealId);
  const person = doc.recipient === "buyer" ? await db.buyer(deal.buyer_id) : await db.seller(deal.seller_id);
  if (!person.phone) return { whatsapp: { ok: false, error: "NO_PHONE" } };
  const phone = person.phone;
  let result: SendResult;
  if (doc.kind === "summary") {
    const m = MESSAGES[person.language];
    result = doc.recipient === "buyer"
      ? await sendWithRetry(() => whatsapp.sendChoice(phone, doc.text ?? "", [{ id: replyId("confirm", doc.id), title: m.confirmButton }, { id: replyId("change", doc.id), title: m.changeButton }]))
      : await sendWithRetry(() => whatsapp.sendText(phone, doc.text ?? ""));
  } else {
    if (!doc.pdf_path) return { whatsapp: { ok: false, error: "NO_FILE" } };
    const pdf = await db.download(doc.pdf_path);
    const mediaUrl = await db.signedUrl(doc.pdf_path, 86_400).catch(() => undefined);
    result = await sendWithRetry(() => whatsapp.sendPdf(phone, pdf, `${doc.text ?? "document"}.pdf`, doc.text ?? "", mediaUrl));
  }
  if (result.ok) {
    await db.updateDocument(doc.id, { sent_at: new Date().toISOString(), wa_message_id: result.messageId });
    // The summary that now reached the buyer moves the deal on, by the status rules.
    const next = doc.kind === "summary" && doc.recipient === "buyer" ? nextDealStatus(deal.status, "summary_sent") : null;
    if (next && next !== deal.status) await db.updateDeal(deal.id, { status: next });
  }
  log.info("document resent", { deal: dealId, kind: doc.kind, recipient: doc.recipient, ok: result.ok });
  return { whatsapp: result };
}
