// After a call (SPEC-phone-calls 14.7, step 1): the WhatsApp deal summary to the buyer in his
// language with Confirm order / Change something, and a copy to the seller in hers. Each is a
// document on the deal; the buttons carry the buyer's document id, so a tap finds its deal.

import { nextDealStatus } from "@/lib/finale/deal-status";
import type { Db, DealRow } from "@/lib/finale/db";
import { summaryText } from "@/lib/finale/summary";
import type { DealState } from "@/lib/deal/types";
import { MESSAGES } from "@/lib/i18n/messages";
import { sendWithRetry } from "./retry.js";
import type { Person } from "../call/session.js";
import type { Log } from "../log.js";
import type { Messenger, SendResult } from "../messaging/messenger.js";

export const replyId = (kind: "confirm" | "change", documentId: string) => `${kind}:${documentId}`;

export interface SummaryOutcome {
  sent: Record<"seller" | "buyer", SendResult | { ok: false; error: "WHATSAPP_NOT_SET" | "NO_PHONE" }>;
  status: DealRow["status"];
}

/**
 * Sends the summary; null when the terms are too incomplete to state. The deal moves to
 * summary_sent only when the buyer's message went out (by the status rules).
 */
export async function sendSummary(input: {
  db: Db;
  deal: DealRow;
  state: DealState;
  people: { seller: Person; buyer: Person };
  agreed: boolean;
  whatsapp: Messenger | null;
  log: Log;
}): Promise<SummaryOutcome | null> {
  const { db, deal, state, people, agreed, whatsapp, log } = input;
  const names = { seller: people.seller.name, buyer: people.buyer.name };
  const buyerText = summaryText(state, people.buyer.language, "buyer", names, agreed);
  const sellerText = summaryText(state, people.seller.language, "seller", names, agreed);
  if (!buyerText || !sellerText) return null;
  const version = (await db.documents(deal.id)).filter((d) => d.kind === "summary" && d.recipient === "buyer").length + 1;
  const sent: SummaryOutcome["sent"] = { seller: { ok: false, error: "WHATSAPP_NOT_SET" }, buyer: { ok: false, error: "WHATSAPP_NOT_SET" } };

  const buyerDoc = await db.addDocument({ deal_id: deal.id, kind: "summary", version, recipient: "buyer", lang: people.buyer.language, text: buyerText, pdf_path: null, sent_at: null, wa_message_id: null });
  if (whatsapp) {
    const m = MESSAGES[people.buyer.language];
    sent.buyer = people.buyer.phone
      ? await sendWithRetry(() => whatsapp.sendChoice(people.buyer.phone, buyerText, [{ id: replyId("confirm", buyerDoc.id), title: m.confirmButton }, { id: replyId("change", buyerDoc.id), title: m.changeButton }]))
      : { ok: false, error: "NO_PHONE" };
    if (sent.buyer.ok) await db.updateDocument(buyerDoc.id, { sent_at: new Date().toISOString(), wa_message_id: sent.buyer.messageId });
  }

  const sellerDoc = await db.addDocument({ deal_id: deal.id, kind: "summary", version, recipient: "seller", lang: people.seller.language, text: sellerText, pdf_path: null, sent_at: null, wa_message_id: null });
  if (whatsapp) {
    sent.seller = people.seller.phone ? await sendWithRetry(() => whatsapp.sendText(people.seller.phone, sellerText)) : { ok: false, error: "NO_PHONE" };
    if (sent.seller.ok) await db.updateDocument(sellerDoc.id, { sent_at: new Date().toISOString(), wa_message_id: sent.seller.messageId });
  }

  let status = deal.status;
  const next = sent.buyer.ok ? nextDealStatus(deal.status, "summary_sent") : null;
  if (next) {
    await db.updateDeal(deal.id, { status: next });
    status = next;
  }
  log.info("summary", { deal: deal.id, version, agreed, buyer: sent.buyer.ok, seller: sent.seller.ok, status });
  return { sent, status };
}
