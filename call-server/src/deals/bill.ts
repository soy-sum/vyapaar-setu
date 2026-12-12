// The bill (SPEC-phone-calls 14.7, step 3): after the buyer confirms, the seller reviews the
// draft in the app and taps Send. A PDF in each person's language goes to Supabase Storage and
// to WhatsApp; the deal becomes bill_sent with its bill date and due date. Also the payment
// reminder (14.8 "Remind on WhatsApp").

import { formatINR } from "@/lib/deal/format";
import { BillError, buildBill, type Bill, type BillKind } from "@/lib/finale/bill";
import { nextDealStatus } from "@/lib/finale/deal-status";
import type { Db, DealRow } from "@/lib/finale/db";
import { MESSAGES } from "@/lib/i18n/messages";
import { fill } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";
import type { Log } from "../log.js";
import { billPdf } from "../quotation/pdf.js";
import { sendWithRetry } from "./retry.js";
import type { Messenger, SendResult } from "../messaging/messenger.js";

export class DealActionError extends Error {
  constructor(readonly code: "NOT_CONFIRMED" | "NOT_BILLED" | "NO_TERMS" | "LINE_INCOMPLETE" | "BAD_DATE" | "NOT_FOUND") {
    super(code);
  }
}

export interface BillOptions {
  kind?: BillKind;
  billDate?: string;
  note?: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The draft bill for a deal, as the seller would send it now. */
export async function draftBill(db: Db, dealId: string, options: BillOptions = {}): Promise<{ bill: Bill; deal: DealRow; languages: Record<"seller" | "buyer", LanguageCode>; phones: Record<"seller" | "buyer", string | null> }> {
  if (options.billDate !== undefined && !ISO_DATE.test(options.billDate)) throw new DealActionError("BAD_DATE");
  const deal = await db.deal(dealId);
  const [seller, buyer, products, documents] = await Promise.all([db.seller(deal.seller_id), db.buyer(deal.buyer_id), db.products(deal.seller_id), db.documents(deal.id)]);
  const version = documents.filter((d) => (d.kind === "proforma" || d.kind === "estimate") && d.recipient === "buyer").length + 1;
  try {
    const bill = buildBill({ deal, seller, buyer, products, version, ...options });
    return { bill, deal, languages: { seller: seller.language, buyer: buyer.language }, phones: { seller: seller.phone, buyer: buyer.phone } };
  } catch (error) {
    if (error instanceof BillError) throw new DealActionError(error.code);
    throw error;
  }
}

export async function sendBill(input: { db: Db; whatsapp: Messenger | null; dealId: string; options?: BillOptions; log: Log }) {
  const { db, whatsapp, dealId, log } = input;
  const { bill, deal, languages, phones } = await draftBill(db, dealId, input.options);
  const next = nextDealStatus(deal.status, "bill_sent");
  if (!next) throw new DealActionError("NOT_CONFIRMED");
  const sent: Record<"seller" | "buyer", SendResult | { ok: false; error: string }> = { seller: { ok: false, error: "WHATSAPP_NOT_SET" }, buyer: { ok: false, error: "WHATSAPP_NOT_SET" } };
  const files: Partial<Record<"seller" | "buyer", string>> = {};
  for (const leg of ["buyer", "seller"] as const) {
    const language = languages[leg];
    const pdf = await billPdf(bill, language);
    const path = `deals/${deal.id}/${bill.number}-${leg}-${language}.pdf`;
    try {
      await db.upload(path, pdf, "application/pdf");
      files[leg] = path;
    } catch (error) {
      log.warn("bill upload failed", { leg, error: String((error as Error).message ?? error) });
    }
    const m = MESSAGES[language];
    if (whatsapp) {
      // Twilio fetches the PDF from a link: a Supabase link that works for 24 hours.
      const path = files[leg];
      const mediaUrl = path ? await Promise.resolve().then(() => db.signedUrl(path, 86_400)).catch(() => undefined) : undefined;
      sent[leg] = phones[leg]
        ? await sendWithRetry(() => whatsapp.sendPdf(phones[leg]!, pdf, `${bill.number}.pdf`, fill(m.billCaption, { kind: bill.kind === "proforma" ? m.bill.proforma : m.bill.estimate, number: bill.number, seller: bill.seller.business ?? bill.seller.name }), mediaUrl))
        : { ok: false, error: "NO_PHONE" };
    }
    const result = sent[leg];
    await db.addDocument({
      deal_id: deal.id, kind: bill.kind, version: Number(bill.number.split("-").at(-1)), recipient: leg, lang: language,
      text: bill.number, pdf_path: files[leg] ?? null,
      sent_at: result.ok ? new Date().toISOString() : null,
      wa_message_id: result.ok ? (result as { messageId: string }).messageId : null,
    });
  }
  // The bill counts as sent once it exists for both; WhatsApp delivery is reported separately.
  await db.updateDeal(deal.id, { status: next, bill_date: bill.billDate, due_date: bill.dueDate });
  log.info("bill sent", { deal: deal.id, number: bill.number, kind: bill.kind, whatsapp: { buyer: sent.buyer.ok, seller: sent.seller.ok } });
  return { number: bill.number, dueDate: bill.dueDate, total: bill.total, whatsapp: { buyer: sent.buyer.ok ? { ok: true } : sent.buyer, seller: sent.seller.ok ? { ok: true } : sent.seller } };
}

/** A polite payment reminder to the buyer in his language (SPEC 14.8). */
export async function remind(input: { db: Db; whatsapp: Messenger | null; dealId: string; log: Log }) {
  const { db, whatsapp, dealId, log } = input;
  const deal = await db.deal(dealId);
  if (deal.status !== "bill_sent" || !deal.due_date) throw new DealActionError("NOT_BILLED");
  const [seller, buyer, documents] = await Promise.all([db.seller(deal.seller_id), db.buyer(deal.buyer_id), db.documents(deal.id)]);
  const bill = documents.filter((d) => (d.kind === "proforma" || d.kind === "estimate") && d.recipient === "buyer").at(-1);
  const total = (deal.terms as { totals?: { total?: number } } | null)?.totals?.total ?? 0;
  const m = MESSAGES[buyer.language];
  const date = new Intl.DateTimeFormat(`${buyer.language}-u-nu-latn`, { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${deal.due_date}T00:00:00Z`));
  const text = fill(m.reminder, { buyer: buyer.name, seller: seller.business_name ?? seller.name, amount: formatINR(total), number: bill?.text ?? "", date });
  const result = whatsapp ? await sendWithRetry(() => whatsapp.sendText(buyer.phone, text)) : { ok: false as const, error: "WHATSAPP_NOT_SET" };
  log.info("reminder", { deal: deal.id, sent: result.ok });
  return { text, whatsapp: result.ok ? { ok: true } : result };
}
