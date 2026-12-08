// Starting a deal call from the app (M5): seller, buyer and catalogue come from Supabase,
// every record line is saved as it happens, and a confirmed deal is quoted on WhatsApp.

import { Db, DEMO_SELLER_ID, floorsFrom, type DealCallRow } from "@/lib/finale/db";
import type { Floors } from "@/lib/deal/types";
import type { Phase } from "./call/coordinator.js";
import type { RecordEntry } from "./call/deal-desk.js";
import type { CallSession, Person, SessionHooks } from "./call/session.js";
import type { Log } from "./log.js";
import { deliverQuotation } from "./quotation/send.js";
import type { WhatsApp } from "./quotation/whatsapp.js";

export class StartError extends Error {
  constructor(readonly code: "SELLER_PHONE_NOT_SET" | "BUYER_NOT_FOUND") {
    super(code);
  }
}

/** What the app shows as the call's status. */
export function callStatus(phase: Phase, dealPhase: string): string {
  switch (phase) {
    case "idle":
    case "dialing_seller":
      return "dialing_seller";
    case "dialing_buyer":
      return "dialing_buyer";
    case "buyer_language":
    case "buyer_consent":
    case "buyer_opening":
      return "opening";
    case "ending":
    case "ended":
      return "ending";
    default:
      return dealPhase === "awaiting_confirmation" ? "read_back" : "in_call";
  }
}

/** The final status: confirmed, not confirmed (talked but no deal), or just ended. */
export function finalStatus(reason: string, consent: boolean | null): string {
  if (reason === "confirmed") return "confirmed";
  return consent ? "not_confirmed" : "ended";
}

export async function loadParties(db: Db, buyerId: string, sellerId = DEMO_SELLER_ID, options: { sellerPhoneOptional?: boolean } = {}): Promise<{ seller: Person; buyer: Person; floors: Floors; sellerId: string; buyerId: string }> {
  const [seller, buyer, products] = await Promise.all([db.seller(sellerId), db.buyer(buyerId).catch(() => null), db.products(sellerId)]);
  if (!buyer || buyer.seller_id !== sellerId) throw new StartError("BUYER_NOT_FOUND");
  // On an app call the seller talks in her browser, so her phone is only for the quotation.
  if (!seller.phone && !options.sellerPhoneOptional) throw new StartError("SELLER_PHONE_NOT_SET");
  return {
    seller: { name: seller.name, phone: seller.phone ?? "", language: seller.language },
    buyer: { name: buyer.name, phone: buyer.phone, language: buyer.language },
    floors: floorsFrom(products),
    sellerId,
    buyerId,
  };
}

/**
 * Saves a call as it goes. Writes happen one after another so turns keep their order, and a
 * failed write is logged, never allowed to disturb the call.
 */
export class CallRecorder {
  private chain: Promise<unknown> = Promise.resolve();
  private status = "";

  constructor(private readonly db: Db, readonly row: DealCallRow, private readonly log: Log) {}

  private queue(what: string, write: () => Promise<unknown>) {
    this.chain = this.chain.then(write).catch((error) => this.log.warn("save failed", { what, callId: this.row.id, error: String((error as Error).message ?? error) }));
    return this.chain;
  }

  hooks(): SessionHooks {
    return {
      record: (entry: RecordEntry) => {
        void this.queue("turn", () =>
          this.db.addTurn({
            call_id: this.row.id,
            seq: entry.seq,
            speaker: entry.speaker,
            visibility: entry.visibility,
            lang: entry.lang,
            original_text: entry.original,
            translated_text: entry.translated,
            terms: null,
          }),
        );
      },
      phase: (phase, dealPhase) => {
        const status = callStatus(phase, dealPhase);
        if (status === this.status || phase === "ended") return;
        this.status = status;
        void this.queue("status", () => this.db.updateCall(this.row.id, { status }));
      },
    };
  }

  /** At the end: status, reason and final terms; the buyer's confirmed language; the quotation. */
  finish(session: CallSession, reason: string, whatsapp: WhatsApp | null, buyerId: string): Promise<unknown> {
    const summary = session.summary();
    void this.queue("end", () =>
      this.db.updateCall(this.row.id, {
        status: finalStatus(reason, summary.buyer.consent),
        end_reason: reason,
        final_terms: summary.deal,
        ended_at: new Date().toISOString(),
      }),
    );
    if (summary.buyer.consent) {
      void this.queue("buyer language", () => this.db.updateBuyer(buyerId, { language: summary.buyer.language, language_confirmed: true }));
    }
    if (reason === "confirmed") {
      void this.queue("quotation", async () => {
        const quotation = await deliverQuotation({
          deal: session.desk.deal,
          callId: this.row.id,
          people: { seller: session.seller, buyer: session.buyer },
          db: this.db,
          whatsapp,
          log: this.log,
        });
        await this.db.updateCall(this.row.id, { quotation });
      });
    }
    return this.chain;
  }
}
