// Starting a deal call from the app: seller, buyer and catalogue come from Supabase; the call
// belongs to a deal (new, or continued); every record line is saved as it happens; the deal
// takes the terms and, when both said yes, the status "agreed on call" (SPEC 14.2-14.3).

import { phoneRules } from "@/lib/deal/state";
import { Db, DEMO_SELLER_ID, floorsFrom, gstRatesFrom, type CallRow, type DealRow } from "@/lib/finale/db";
import { gstType, type GstType } from "@/lib/finale/gst";
import type { DealSetup } from "./call/deal-desk.js";
import { nextDealStatus } from "@/lib/finale/deal-status";
import type { Floors, Price } from "@/lib/deal/types";
import type { Phase } from "./call/coordinator.js";
import type { RecordEntry } from "./call/deal-desk.js";
import type { CallSession, LiveView, Person, SessionHooks } from "./call/session.js";
import type { CardEvent } from "@/lib/deal/card";
import { catalogueFor } from "@/lib/deal/pricing";
import type { Log } from "./log.js";
import { deliverQuotation } from "./quotation/send.js";
import type { WhatsApp } from "./quotation/whatsapp.js";

export class StartError extends Error {
  constructor(readonly code: "SELLER_PHONE_NOT_SET" | "BUYER_NOT_FOUND" | "DEAL_NOT_FOUND" | "DEAL_CLOSED") {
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

/** What the deal record keeps besides the engine's terms (SPEC 14.5). */
export interface DealContext {
  validityDays: number;
  gstType: GstType | null;
  /** The last agreed rate to this buyer per catalogue id: seller only, for the card. */
  lastRates?: Record<string, Price>;
}

/**
 * The rate each product was last agreed at with this buyer (SPEC 14.4, seller-only context),
 * from deals that got past drafting, newest first.
 */
export function lastRatesFrom(deals: Pick<DealRow, "status" | "terms" | "updated_at">[]): Record<string, Price> {
  const rates: Record<string, Price> = {};
  const agreed = deals.filter((d) => d.status !== "drafting").sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  for (const deal of agreed) {
    const lines = (deal.terms as { lines?: { product: string | null; sizeMm: number | null; price: Price | null }[] } | null)?.lines ?? [];
    for (const line of lines) {
      const item = catalogueFor(line);
      if (item && line.price?.unit && !rates[item.id]) rates[item.id] = line.price;
    }
  }
  return rates;
}

export async function loadParties(db: Db, buyerId: string, sellerId = DEMO_SELLER_ID, options: { sellerPhoneOptional?: boolean } = {}): Promise<{
  seller: Person;
  buyer: Person;
  floors: Floors;
  sellerId: string;
  buyerId: string;
  /** Phone rules: freight from the seller's default, delivery place from the buyer's city; GST rates per product. */
  setup: Omit<DealSetup, "floors">;
  /** Language confirmed on an earlier call: shorter opening (SPEC 14.4). */
  returningBuyer: boolean;
  context: DealContext;
}> {
  const [seller, buyer, products, pastDeals] = await Promise.all([
    db.seller(sellerId),
    db.buyer(buyerId).catch(() => null),
    db.products(sellerId),
    // Only for the card's last rates: never stops a call.
    Promise.resolve().then(() => db.deals(sellerId, buyerId)).catch(() => [] as DealRow[]),
  ]);
  if (!buyer || buyer.seller_id !== sellerId) throw new StartError("BUYER_NOT_FOUND");
  // On an app call the seller talks in her browser, so her phone is only for the quotation.
  if (!seller.phone && !options.sellerPhoneOptional) throw new StartError("SELLER_PHONE_NOT_SET");
  return {
    seller: { name: seller.name, phone: seller.phone ?? "", language: seller.language },
    buyer: { name: buyer.name, phone: buyer.phone, language: buyer.language },
    floors: floorsFrom(products),
    sellerId,
    buyerId,
    setup: {
      rules: phoneRules({ freightPaidBy: seller.default_freight_payer ?? "buyer", ...(buyer.city?.trim() ? { deliveryPlace: buyer.city.trim() } : {}) }),
      gstRates: gstRatesFrom(products, seller.default_gst_rate ?? 18),
    },
    returningBuyer: buyer.language_confirmed,
    context: { validityDays: seller.default_validity_days ?? 7, gstType: gstType(seller.state, buyer.state), lastRates: lastRatesFrom(pastDeals) },
  };
}

/**
 * Saves a call as it goes. Writes happen one after another so turns keep their order, and a
 * failed write is logged, never allowed to disturb the call.
 */
export class CallRecorder {
  private chain: Promise<unknown> = Promise.resolve();
  private status = "";

  constructor(private readonly db: Db, readonly row: CallRow, readonly deal: DealRow, private readonly log: Log, private readonly context: DealContext = { validityDays: 7, gstType: null }) {}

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
      live: (view) => this.live(view),
    };
  }

  private liveView: (LiveView & { recent: (CardEvent & { at: string })[] }) | null = null;
  private liveTimer: NodeJS.Timeout | null = null;

  /**
   * The live card for the seller's app (SPEC 14.6), saved on the call row at most every 400 ms:
   * the app polls it. The latest view always wins; recent events are kept for the event line.
   */
  live(view: LiveView): void {
    const at = new Date().toISOString();
    const recent = [...(this.liveView?.recent ?? []), ...view.events.map((event) => ({ ...event, at }))].slice(-12);
    this.liveView = { ...view, recent };
    if (this.liveTimer) return;
    this.liveTimer = setTimeout(() => {
      this.liveTimer = null;
      const latest = this.liveView;
      if (!latest) return;
      void this.queue("live", () => this.db.updateCall(this.row.id, { live: { card: latest.card, talk: latest.talk, events: latest.recent, at: new Date().toISOString() } }));
    }, 400);
  }

  /**
   * At the end: the call's status and reason; the deal's terms, credit days, title and status
   * (agreed on call only through nextDealStatus); the buyer's confirmed language; the quotation.
   */
  finish(session: CallSession, reason: string, whatsapp: WhatsApp | null, buyerId: string): Promise<unknown> {
    const summary = session.summary();
    void this.queue("end", () =>
      this.db.updateCall(this.row.id, {
        status: finalStatus(reason, summary.buyer.consent),
        end_reason: reason,
        ended_at: new Date().toISOString(),
      }),
    );
    // The engine's terms, plus what the documents need: validity and IGST or CGST + SGST.
    const terms = { ...summary.deal, validityDays: this.context.validityDays, gstType: this.context.gstType };
    const agreed = reason === "confirmed" ? nextDealStatus(this.deal.status, "agreed_on_call") : null;
    const title = titleFromTerms(terms);
    // A call where nothing was said leaves the deal as it was.
    if (terms.lines.length > 0 || agreed) {
      void this.queue("deal", () =>
        this.db.updateDeal(this.deal.id, {
          terms,
          still_to_agree: terms.stillToAgree,
          credit_days: terms.creditDays,
          ...(title ? { title } : {}),
          ...(agreed ? { status: agreed } : {}),
        }),
      );
    }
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
        // One document per copy, until M6.4 replaces this with the summary and the bill.
        for (const leg of ["seller", "buyer"] as const) {
          const sent = quotation.whatsapp[leg];
          await this.db.addDocument({
            deal_id: this.deal.id,
            kind: "quotation",
            version: 1,
            recipient: leg,
            lang: (leg === "seller" ? session.seller : session.buyer).language,
            text: quotation.number,
            pdf_path: quotation.files[leg] ?? null,
            sent_at: sent.ok ? new Date().toISOString() : null,
            wa_message_id: sent.ok ? sent.messageId : null,
          });
        }
      });
    }
    return this.chain;
  }
}

/** "E6013 2.5 mm · 50 box", from the deal's first line; null if no product was agreed. */
export function titleFromTerms(terms: { lines: { product: string | null; sizeMm: number | null; quantity: { amount: number; unit: string | null } | null }[] }): string | null {
  const [first, ...rest] = terms.lines;
  if (!first?.product) return null;
  const label = [first.product, first.sizeMm ? `${first.sizeMm} mm` : null].filter(Boolean).join(" ");
  const quantity = first.quantity ? ` · ${first.quantity.amount.toLocaleString("en-IN")} ${first.quantity.unit ?? ""}`.trimEnd() : "";
  return `${label}${quantity}${rest.length ? ` + ${rest.length} more` : ""}`;
}

/** A new deal's title until its terms name a product: "Ram · 10 Dec". */
export function newDealTitle(buyerName: string, at = new Date()): string {
  return `${buyerName} · ${new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(at)}`;
}

/**
 * The deal a call belongs to: the one asked for (if it may still take a call), or a new one.
 * Continuing moves the deal back to drafting, by the status rules.
 */
export async function dealForCall(db: Db, input: { sellerId: string; buyerId: string; buyerName: string; dealId?: string }): Promise<DealRow> {
  if (!input.dealId) return db.createDeal({ seller_id: input.sellerId, buyer_id: input.buyerId, title: newDealTitle(input.buyerName) });
  const deal = await db.deal(input.dealId).catch(() => null);
  if (!deal || deal.seller_id !== input.sellerId || deal.buyer_id !== input.buyerId) throw new StartError("DEAL_NOT_FOUND");
  const next = nextDealStatus(deal.status, "call_started");
  if (!next) throw new StartError("DEAL_CLOSED");
  return next === deal.status ? deal : db.updateDeal(deal.id, { status: next });
}
