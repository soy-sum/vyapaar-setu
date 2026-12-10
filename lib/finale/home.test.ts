import { describe, expect, it } from "vitest";
import type { DealRow, Seller } from "./db";
import { buildHome, daysBetween, firstBillGaps, lastRatesFrom } from "./home";

const terms = (total: number, price = 1480) => ({ lines: [{ product: "E6013", sizeMm: 2.5, quantity: { amount: 50, unit: "box" }, price: { amount: price, unit: "per_box" } }], totals: { total } });
const deal = (id: string, over: Partial<DealRow>): DealRow => ({ id, seller_id: "s", buyer_id: "b1", title: `Deal ${id}`, status: "drafting", terms: null, still_to_agree: null, credit_days: null, bill_date: null, due_date: null, paid_at: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", ...over });
const buyers = [{ id: "b1", name: "Abhinav", phone: "9800000002" }, { id: "b2", name: "Ram", phone: "9800000003" }];
const NOW = Date.parse("2026-12-10T06:00:00Z");

describe("home", () => {
  it("To collect: billed deals, most overdue first, with this week's and overdue sums; paid deals drop out", () => {
    const home = buildHome({
      today: "2026-12-10", now: NOW, buyers, calls: [],
      deals: [
        deal("a", { status: "bill_sent", due_date: "2026-12-14", terms: terms(87320) }),
        deal("b", { status: "bill_sent", due_date: "2026-12-05", terms: terms(50000), buyer_id: "b2" }),
        deal("c", { status: "bill_sent", due_date: "2026-12-30", terms: terms(10000) }),
        deal("d", { status: "paid", due_date: "2026-12-01", terms: terms(99999) }),
      ],
    });
    expect(home.toCollect.map((c) => [c.dealId, c.buyer, c.overdueDays])).toEqual([["b", "Ram", 5], ["a", "Abhinav", -4], ["c", "Abhinav", -20]]);
    expect(home.dueThisWeek).toBe(87320);
    expect(home.overdue).toBe(50000);
  });

  it("To ping: no reply for a day, a change asked, agreed but not sent, a call that ended without agreement", () => {
    const home = buildHome({
      today: "2026-12-10", now: NOW, buyers,
      deals: [
        deal("fresh", { status: "summary_sent", updated_at: "2026-12-10T01:00:00Z" }),
        deal("stale", { status: "summary_sent", updated_at: "2026-12-08T01:00:00Z" }),
        deal("change", { status: "changes_asked", updated_at: "2026-12-09T01:00:00Z" }),
        deal("agreed", { status: "agreed_on_call", updated_at: "2026-12-09T02:00:00Z" }),
        deal("nope", { status: "drafting" }),
        deal("live", { status: "drafting" }),
        deal("older", { status: "drafting" }),
      ],
      calls: [
        { deal_id: "nope", status: "not_confirmed", started_at: "2026-12-09T03:00:00Z", ended_at: "2026-12-09T03:05:00Z" },
        { deal_id: "older", status: "ended", started_at: "2026-12-08T03:00:00Z", ended_at: "2026-12-08T03:05:00Z" },
        { deal_id: "live", status: "in_call", started_at: "2026-12-10T05:00:00Z", ended_at: null },
      ],
    });
    expect(home.toPing.map((p) => [p.dealId, p.reason, p.phone])).toEqual([
      ["stale", "no_reply", "9800000002"], ["change", "change_asked", "9800000002"], ["agreed", "agreed_not_sent", "9800000002"], ["nope", "no_agreement", "9800000002"],
    ]);
  });

  it("first bill: what is missing for the seller's bill type", () => {
    const seller = { business_name: null, city: "Ludhiana", state: null, gstin: null, bill_type: "tax_invoice" } as unknown as Seller;
    expect(firstBillGaps(seller, [{ hsn_code: null }])).toEqual(["Business name", "State", "GSTIN", "HSN code for each product"]);
    expect(firstBillGaps({ ...seller, bill_type: "estimate", business_name: "R", state: "Punjab" }, [])).toEqual(["Your products"]);
  });

  it("last rate per product comes from the newest deal past drafting", () => {
    const rates = lastRatesFrom([
      deal("old", { status: "paid", terms: terms(1, 1400), updated_at: "2026-11-01T00:00:00Z" }),
      deal("new", { status: "order_confirmed", terms: terms(1, 1460), updated_at: "2026-12-01T00:00:00Z" }),
      deal("draft", { status: "drafting", terms: terms(1, 1300), updated_at: "2026-12-09T00:00:00Z" }),
    ]);
    expect(rates).toEqual({ "E6013-2.5": { amount: 1460, unit: "per_box" } });
    expect(daysBetween("2026-12-31", "2027-01-02")).toBe(2);
  });
});
