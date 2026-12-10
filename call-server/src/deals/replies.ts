// The buyer's tap on the summary (SPEC-phone-calls 14.7, step 2), from the WhatsApp webhook:
// Confirm order → order_confirmed; Change something → changes_asked. The seller hears about it
// on WhatsApp, and the buyer gets a short thank-you. Only the buyer of that deal may answer.

import { createHmac, timingSafeEqual } from "node:crypto";
import { formatINR } from "@/lib/deal/format";
import { nextDealStatus } from "@/lib/finale/deal-status";
import type { Db } from "@/lib/finale/db";
import { MESSAGES } from "@/lib/i18n/messages";
import { fill } from "@/lib/i18n/setu-lines";
import { maskPhone } from "../config.js";
import type { Log } from "../log.js";
import { waNumber, type WhatsApp } from "../quotation/whatsapp.js";

/** Meta signs each webhook body with the app secret: X-Hub-Signature-256: sha256=<hex>. */
export function validSignature(body: string, header: string | undefined, appSecret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(body, "utf8").digest();
  const given = Buffer.from(header.slice(7), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export interface ButtonReply {
  from: string;
  id: string;
  messageId: string;
}

/** Button taps in a webhook body: interactive replies, and quick replies on a template. */
export function buttonReplies(body: unknown): ButtonReply[] {
  const replies: ButtonReply[] = [];
  const entries = (body as { entry?: { changes?: { value?: { messages?: unknown[] } }[] }[] })?.entry ?? [];
  for (const entry of entries) {
    for (const change of entry.changes ?? []) {
      for (const raw of change.value?.messages ?? []) {
        const message = raw as { from?: string; id?: string; type?: string; interactive?: { type?: string; button_reply?: { id?: string } }; button?: { payload?: string } };
        const id = message.type === "interactive" && message.interactive?.type === "button_reply" ? message.interactive.button_reply?.id : message.type === "button" ? message.button?.payload : undefined;
        if (id && message.from && message.id) replies.push({ from: message.from, id, messageId: message.id });
      }
    }
  }
  return replies;
}

export type ReplyOutcome = "confirmed" | "change_asked" | "ignored";

export async function handleReply(input: { db: Db; whatsapp: WhatsApp | null; reply: ButtonReply; log: Log }): Promise<ReplyOutcome> {
  const { db, whatsapp, reply, log } = input;
  const match = /^(confirm|change):([\w-]{8,})$/.exec(reply.id);
  if (!match) return "ignored";
  const [, kind, documentId] = match;
  const doc = await db.document(documentId).catch(() => null);
  if (!doc || doc.kind !== "summary" || doc.recipient !== "buyer") return "ignored";
  const deal = await db.deal(doc.deal_id);
  const [buyer, seller] = await Promise.all([db.buyer(deal.buyer_id), db.seller(deal.seller_id)]);
  // Only the buyer of this deal, from his own number.
  if (waNumber(buyer.phone) !== waNumber(reply.from)) {
    log.warn("whatsapp reply from another number", { from: maskPhone(reply.from), deal: deal.id });
    return "ignored";
  }
  const next = nextDealStatus(deal.status, kind === "confirm" ? "buyer_confirmed" : "buyer_asked_change");
  if (!next) {
    log.info("whatsapp reply ignored", { deal: deal.id, status: deal.status, kind });
    return "ignored";
  }
  await db.updateDocument(doc.id, { buyer_reply: kind === "confirm" ? "confirm" : "change", replied_at: new Date().toISOString() });
  await db.updateDeal(deal.id, { status: next });
  log.info("buyer replied", { deal: deal.id, kind, status: next });

  if (whatsapp) {
    const total = (deal.terms as { totals?: { total?: number } } | null)?.totals?.total;
    const sm = MESSAGES[seller.language];
    const bm = MESSAGES[buyer.language];
    const names = { buyer: buyer.name, seller: seller.name, total: total ? formatINR(total) : "" };
    if (seller.phone) await whatsapp.sendText(seller.phone, fill(kind === "confirm" ? sm.buyerConfirmed : sm.buyerAskedChange, names));
    await whatsapp.sendText(buyer.phone, fill(kind === "confirm" ? bm.thanksConfirm : bm.thanksChange, names));
  }
  return kind === "confirm" ? "confirmed" : "change_asked";
}
