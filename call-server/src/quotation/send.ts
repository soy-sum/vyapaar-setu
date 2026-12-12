// After both say yes: one quotation, rendered in each person's language, kept in Supabase
// Storage (when configured) and sent to each on WhatsApp (when configured).

import { buildQuotation } from "@/lib/deal/quotation";
import type { DealState } from "@/lib/deal/types";
import type { Db } from "@/lib/finale/db";
import { LABELS } from "@/lib/i18n/labels";
import type { Leg } from "../telephony.js";
import type { Log } from "../log.js";
import type { Person } from "../call/session.js";
import { quotationPdf } from "./pdf.js";
import type { Messenger, SendResult } from "../messaging/messenger.js";

export interface QuotationRecord {
  number: string;
  total: number;
  files: Partial<Record<Leg, string>>;
  whatsapp: Record<Leg, SendResult | { ok: false; error: "WHATSAPP_NOT_SET" | "NO_PHONE" }>;
}

export const quotationNumber = (callId: string) => `VS-${callId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;

export async function deliverQuotation(input: {
  deal: DealState;
  callId: string;
  people: Record<Leg, Person>;
  db: Db | null;
  whatsapp: Messenger | null;
  log: Log;
  now?: number;
}): Promise<QuotationRecord> {
  const { deal, callId, people, db, whatsapp, log } = input;
  const number = quotationNumber(callId);
  const quotation = { ...buildQuotation(deal, input.now ?? Date.now()), number };
  const record: QuotationRecord = {
    number,
    total: quotation.total,
    files: {},
    whatsapp: { seller: { ok: false, error: "WHATSAPP_NOT_SET" }, buyer: { ok: false, error: "WHATSAPP_NOT_SET" } },
  };
  for (const leg of ["seller", "buyer"] as Leg[]) {
    const person = people[leg];
    const pdf = await quotationPdf(quotation, person.language, { number, sellerName: people.seller.name, buyerName: people.buyer.name });
    const filename = `Quotation_${number}_${person.language}.pdf`;
    if (db) {
      const path = `${callId}/${leg}-${person.language}.pdf`;
      try {
        await db.upload(path, pdf, "application/pdf");
        record.files[leg] = path;
      } catch (error) {
        log.warn("quotation upload failed", { leg, error: String((error as Error).message ?? error) });
      }
    }
    if (whatsapp) {
      record.whatsapp[leg] = person.phone
        ? await whatsapp.sendPdf(person.phone, pdf, filename, `${LABELS[person.language].quotation} ${number}`)
        : { ok: false, error: "NO_PHONE" };
    }
  }
  log.info("quotation delivered", { callId, number, files: Object.keys(record.files), whatsapp: { seller: record.whatsapp.seller.ok, buyer: record.whatsapp.buyer.ok } });
  return record;
}
