// The buyer's answer to the summary (SPEC-phone-calls 14.7, step 2): a Meta button tap, or with
// Twilio a text reply (1 / yes → confirm, 2 / no → change). Confirm order → order_confirmed;
// Change something → changes_asked. The seller hears about it
// on WhatsApp, and the buyer gets a short thank-you. Only the buyer of that deal may answer.

import { createHmac, timingSafeEqual } from "node:crypto";
import { formatINR } from "@/lib/deal/format";
import { nextDealStatus } from "@/lib/finale/deal-status";
import type { Db, DealRow, DocumentRow } from "@/lib/finale/db";
import { MESSAGES } from "@/lib/i18n/messages";
import { fill } from "@/lib/i18n/setu-lines";
import { maskPhone } from "../config.js";
import type { Log } from "../log.js";
import { waNumber } from "../quotation/whatsapp.js";
import type { Messenger } from "../messaging/messenger.js";
import { yesNo } from "../call/answers.js";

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

/**
 * A text reply to the summary (Twilio's sandbox has no buttons): 1 or a yes word confirms the
 * order, 2 or a no word asks for a change. Words: confirm / change, and the call's own yes/no
 * words in the six languages (haan, হ্যাঁ, yes … na, না …). Anything else: null.
 */
export function replyKind(text: string): "confirm" | "change" | null {
  const clean = text.trim().toLowerCase().replace(/[.!।,\s]+$/u, "");
  if (/^1\b/.test(clean) || /^(confirm|confirmed|order confirm)$/.test(clean)) return "confirm";
  if (/^2\b/.test(clean) || /^(change|change something)$/.test(clean)) return "change";
  const answer = yesNo(clean);
  return answer === "yes" ? "confirm" : answer === "no" ? "change" : null;
}

/** A Meta button tap: its id names the summary it answers. */
export async function handleReply(input: { db: Db; whatsapp: Messenger | null; reply: ButtonReply; log: Log }): Promise<ReplyOutcome> {
  const match = /^(confirm|change):([\w-]{8,})$/.exec(input.reply.id);
  if (!match) return "ignored";
  return decide({ ...input, from: input.reply.from, kind: match[1] as "confirm" | "change", documentId: match[2] });
}

/**
 * A text reply (Twilio): it answers this buyer's latest summary that is still waiting (summary
 * sent, or a change asked). Unclear text gets a reminder of how to answer, only if one is waiting.
 */
export async function handleTextReply(input: { db: Db; whatsapp: Messenger | null; from: string; text: string; log: Log }): Promise<ReplyOutcome> {
  const { db, whatsapp, from, text, log } = input;
  const buyers = (await db.buyers()).filter((b) => waNumber(b.phone) === waNumber(from.replace(/^whatsapp:/, "")));
  if (buyers.length === 0) {
    log.info("whatsapp text from an unknown number", { from: maskPhone(from) });
    return "ignored";
  }
  const waiting: { deal: DealRow; doc: DocumentRow }[] = [];
  for (const buyer of buyers) {
    for (const deal of await db.deals(buyer.seller_id, buyer.id)) {
      if (deal.status !== "summary_sent" && deal.status !== "changes_asked") continue;
      const doc = (await db.documents(deal.id)).filter((d) => d.kind === "summary" && d.recipient === "buyer").at(-1);
      if (doc) waiting.push({ deal, doc });
    }
  }
  waiting.sort((a, b) => b.doc.created_at.localeCompare(a.doc.created_at));
  const latest = waiting[0];
  const kind = replyKind(text);
  if (!latest) return "ignored";
  if (!kind) {
    const buyer = buyers.find((b) => b.id === latest.deal.buyer_id)!;
    if (whatsapp) await whatsapp.sendText(buyer.phone, MESSAGES[buyer.language].askReply);
    return "ignored";
  }
  return decide({ db, whatsapp, from, kind, documentId: latest.doc.id, log });
}

/** Moves the deal by the status rules, then tells the seller and thanks the buyer. */
async function decide(input: { db: Db; whatsapp: Messenger | null; from: string; kind: "confirm" | "change"; documentId: string; log: Log }): Promise<ReplyOutcome> {
  const { db, whatsapp, from, kind, documentId, log } = input;
  const doc = await db.document(documentId).catch(() => null);
  if (!doc || doc.kind !== "summary" || doc.recipient !== "buyer") return "ignored";
  const deal = await db.deal(doc.deal_id);
  const [buyer, seller] = await Promise.all([db.buyer(deal.buyer_id), db.seller(deal.seller_id)]);
  // Only the buyer of this deal, from his own number.
  if (waNumber(buyer.phone) !== waNumber(from.replace(/^whatsapp:/, ""))) {
    log.warn("whatsapp reply from another number", { from: maskPhone(from), deal: deal.id });
    return "ignored";
  }
  const next = nextDealStatus(deal.status, kind === "confirm" ? "buyer_confirmed" : "buyer_asked_change");
  if (!next) {
    log.info("whatsapp reply ignored", { deal: deal.id, status: deal.status, kind });
    return "ignored";
  }
  await db.updateDocument(doc.id, { buyer_reply: kind, replied_at: new Date().toISOString() });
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
