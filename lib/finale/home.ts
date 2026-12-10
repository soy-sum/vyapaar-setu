// The seller's morning (SPEC-phone-calls 14.8): who to collect money from, and who to ping.
// Pure: built from deals, buyers and calls; dates are India dates (YYYY-MM-DD).

import { catalogueFor } from "@/lib/deal/pricing";
import type { Price } from "@/lib/deal/types";
import type { Buyer, CallRow, DealRow, Product, Seller } from "./db";

const DAY = 86_400_000;

export const dealTotal = (deal: Pick<DealRow, "terms">): number | null => (deal.terms as { totals?: { total?: number } } | null)?.totals?.total ?? null;

/** Whole days from a to b (both YYYY-MM-DD); positive when b is later. */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);

export interface CollectItem {
  dealId: string;
  title: string;
  buyerId: string;
  buyer: string;
  amount: number;
  dueDate: string;
  /** Positive: days overdue; 0 due today; negative: days left. */
  overdueDays: number;
}

export type PingReason = "no_reply" | "change_asked" | "no_agreement" | "agreed_not_sent";

export interface PingItem {
  dealId: string;
  title: string;
  buyerId: string;
  buyer: string;
  /** For "Message": opens a WhatsApp chat from the seller's own phone. */
  phone: string | null;
  reason: PingReason;
  since: string;
}

export interface Home {
  toCollect: CollectItem[];
  toPing: PingItem[];
  /** "₹X to collect this week · ₹Y overdue". */
  dueThisWeek: number;
  overdue: number;
}

export function buildHome(input: { deals: DealRow[]; buyers: Pick<Buyer, "id" | "name" | "phone">[]; calls: Pick<CallRow, "deal_id" | "status" | "ended_at" | "started_at">[]; today: string; now?: number }): Home {
  const names = new Map(input.buyers.map((b) => [b.id, b.name]));
  const phones = new Map(input.buyers.map((b) => [b.id, b.phone]));
  const now = input.now ?? Date.now();
  const toCollect: CollectItem[] = [];
  const toPing: PingItem[] = [];
  for (const deal of input.deals) {
    const buyer = names.get(deal.buyer_id) ?? "Buyer";
    const base = { dealId: deal.id, title: deal.title, buyerId: deal.buyer_id, buyer };
    const ping = { ...base, phone: phones.get(deal.buyer_id) ?? null };
    if (deal.status === "bill_sent" && deal.due_date) {
      toCollect.push({ ...base, amount: dealTotal(deal) ?? 0, dueDate: deal.due_date, overdueDays: daysBetween(deal.due_date, input.today) });
      continue;
    }
    if (deal.status === "summary_sent" && now - Date.parse(deal.updated_at) >= DAY) toPing.push({ ...ping, reason: "no_reply", since: deal.updated_at });
    else if (deal.status === "changes_asked") toPing.push({ ...ping, reason: "change_asked", since: deal.updated_at });
    else if (deal.status === "agreed_on_call") toPing.push({ ...ping, reason: "agreed_not_sent", since: deal.updated_at });
    else if (deal.status === "drafting") {
      // A call that ended without agreement, and nothing running now.
      const calls = input.calls.filter((c) => c.deal_id === deal.id).sort((a, b) => b.started_at.localeCompare(a.started_at));
      const last = calls[0];
      if (last && last.ended_at && last.status !== "confirmed") toPing.push({ ...ping, reason: "no_agreement", since: last.ended_at });
    }
  }
  toCollect.sort((a, b) => b.overdueDays - a.overdueDays || b.amount - a.amount);
  // One "ended without agreement" per buyer (the newest): one call settles them all.
  const newest = new Map<string, string>();
  for (const p of toPing) if (p.reason === "no_agreement" && p.since > (newest.get(p.buyerId) ?? "")) newest.set(p.buyerId, p.since);
  const pings = toPing.filter((p) => p.reason !== "no_agreement" || p.since === newest.get(p.buyerId));
  pings.sort((a, b) => a.since.localeCompare(b.since));
  return {
    toCollect,
    toPing: pings,
    dueThisWeek: toCollect.filter((c) => c.overdueDays <= 0 && c.overdueDays > -7).reduce((sum, c) => sum + c.amount, 0),
    overdue: toCollect.filter((c) => c.overdueDays > 0).reduce((sum, c) => sum + c.amount, 0),
  };
}

/** "Get ready for your first bill" (SPEC 14.8): what is still missing, until nothing is. */
export function firstBillGaps(seller: Seller, products: Pick<Product, "hsn_code">[]): string[] {
  const gaps: string[] = [];
  if (!seller.business_name) gaps.push("Business name");
  if (!seller.city) gaps.push("City");
  if (!seller.state) gaps.push("State");
  if (seller.bill_type === "tax_invoice" && !seller.gstin) gaps.push("GSTIN");
  if (products.length === 0) gaps.push("Your products");
  else if (seller.bill_type === "tax_invoice" && products.some((p) => !p.hsn_code)) gaps.push("HSN code for each product");
  return gaps;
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
