import { describe, expect, it } from "vitest";
import { createDeal, processTurn, requestClose } from "@/lib/deal/engine";
import { phoneRules } from "@/lib/deal/state";
import type { DealState, Extraction } from "@/lib/deal/types";
import { billGaps, buildBill, BillError } from "./bill";
import type { Buyer, DealRow, Product, Seller } from "./db";
import { nextDealStatus } from "./deal-status";
import { summaryText } from "./summary";

const SELLER = { id: "s1", name: "Soumya", business_name: "Rathore Electrodes", state: "Punjab", gstin: "03ABCDE1234F1Z5", bill_type: "tax_invoice", default_gst_rate: 18, default_validity_days: 7 } as Seller;
const BUYER = { id: "b1", name: "Abhinav", city: "Ludhiana", state: "Punjab" } as Buyer;
const PRODUCTS = [{ name: "E6013", size_grade: "2.5", hsn_code: "8311", gst_rate: 18 } as Product, { name: "E7018", size_grade: "3.15", hsn_code: null, gst_rate: 12 } as Product];
const line = (product: string, sizeMm: number, amount: number, price: number) => ({ product, sizeMm, quantity: { amount, unit: "box" }, price: { amount: price, unit: "per_box" } });
const deal = (terms: object, credit: number | null = 30) => ({ id: "abcdef12-3456", terms, credit_days: credit }) as Pick<DealRow, "id" | "terms" | "credit_days">;
const TERMS = { lines: [line("E6013", 2.5, 50, 1480)], terms: { creditDays: 30, freightPaidBy: "buyer", deliveryDays: 7, gst: "extra", paymentTerms: "credit", deliveryPlace: "Ludhiana" }, validityDays: 7, gstType: "cgst_sgst" };

describe("bill", () => {
  it("proforma in the same state: CGST + SGST halves, HSN, due date from the bill date", () => {
    const bill = buildBill({ deal: deal(TERMS), seller: SELLER, buyer: BUYER, products: PRODUCTS, billDate: "2026-12-10" });
    expect(bill).toMatchObject({ kind: "proforma", number: "PI-ABCDEF-1", dueDate: "2027-01-09", taxable: 74000, gst: { cgst: 6660, sgst: 6660 }, gstTotal: 13320, total: 87320 });
    expect(bill.lines[0]).toMatchObject({ label: "E6013 2.5 mm", hsn: "8311", gstRate: 18 });
    expect(billGaps(bill)).toEqual([]);
  });

  it("the states as they are now decide IGST or CGST + SGST, over what was saved at the call", () => {
    const saved = { ...TERMS, gstType: null };
    expect(buildBill({ deal: deal(saved), seller: SELLER, buyer: { ...BUYER, state: "West Bengal" } as Buyer, products: PRODUCTS, billDate: "2026-12-10" }).gst).toEqual({ igst: 13320 });
    expect(buildBill({ deal: deal({ ...TERMS, gstType: "igst" }), seller: SELLER, buyer: BUYER, products: PRODUCTS, billDate: "2026-12-10" }).gst).toEqual({ cgst: 6660, sgst: 6660 });
    expect(buildBill({ deal: deal({ ...TERMS, gstType: "igst" }), seller: { ...SELLER, state: null } as Seller, buyer: BUYER, products: PRODUCTS, billDate: "2026-12-10" }).gst).toEqual({ igst: 13320 });
  });

  it("each product keeps its own GST rate; a missing HSN or GSTIN is listed for a proforma", () => {
    const terms = { ...TERMS, lines: [line("E6013", 2.5, 10, 1000), line("E7018", 3.15, 10, 1000)], gstType: "igst" };
    const bill = buildBill({ deal: deal(terms), seller: { ...SELLER, gstin: null }, buyer: { ...BUYER, state: "West Bengal" } as Buyer, products: PRODUCTS, billDate: "2026-12-10" });
    expect(bill).toMatchObject({ gst: { igst: 3000 }, gstRate: null, total: 23000 });
    expect(billGaps(bill)).toEqual(["Your GSTIN", "HSN code for each product"]);
  });

  it("GST included in the rates is taken out of the taxable value; advance is due on the bill date", () => {
    const terms = { ...TERMS, terms: { ...TERMS.terms, gst: "inclusive", paymentTerms: "advance" } };
    const bill = buildBill({ deal: deal(terms, 0), seller: SELLER, buyer: BUYER, products: PRODUCTS, billDate: "2026-12-10" });
    expect(bill.total).toBe(74000);
    expect(bill.taxable + bill.gstTotal).toBeCloseTo(74000, 2);
    expect(bill.dueDate).toBe("2026-12-10");
  });

  it("an estimate needs no GSTIN or HSN; no terms means no bill", () => {
    const bill = buildBill({ deal: deal(TERMS), seller: { ...SELLER, bill_type: "estimate", gstin: null }, buyer: BUYER, products: [], billDate: "2026-12-10" });
    expect(bill.kind).toBe("estimate");
    expect(billGaps(bill)).toEqual([]);
    expect(() => buildBill({ deal: deal({ lines: [] }), seller: SELLER, buyer: BUYER, products: [] })).toThrow(BillError);
  });

  it("the seller may mark an order confirmed when the buyer confirmed another way, never after the bill", () => {
    expect(nextDealStatus("agreed_on_call", "seller_marked_confirmed")).toBe("order_confirmed");
    expect(nextDealStatus("changes_asked", "seller_marked_confirmed")).toBe("order_confirmed");
    expect(nextDealStatus("bill_sent", "seller_marked_confirmed")).toBeNull();
    expect(nextDealStatus("drafting", "seller_marked_confirmed")).toBeNull();
  });
});

describe("WhatsApp summary", () => {
  const NO = { credit_days: null, freight_paid_by: null, delivery_days: null, gst: null, payment_terms: null, delivery_place: null };
  let n = 0;
  const say = (s: DealState, party: "seller" | "buyer", over: Omit<Partial<Extraction>, "terms"> & { terms?: Partial<Extraction["terms"]> }) =>
    processTurn(s, { id: `t${++n}`, party, at: n, extraction: { transcript_clean: "", translation: "T", translation_english: "", intent: "offer", items: [], llm_confidence: 0.95, notes: "", numbers: "checked", ...over, terms: { ...NO, ...over.terms } } as Extraction }).state;
  const item = { product_code: "E6013", size_mm: 2.5, quantity: 50, quantity_unit: "box" as const, price: 1480, price_unit: "per_box" as const, raw_number_text: "" };

  it("states the agreed terms in the reader's language, from templates, with the total; never asks 'do you confirm?'", () => {
    let s: DealState = { ...createDeal(), rules: phoneRules({ freightPaidBy: "buyer", deliveryPlace: "Kolkata" }) };
    s = say(s, "seller", { items: [item], terms: { gst: "extra", payment_terms: "advance", delivery_days: 7 } });
    s = requestClose(s, "buyer").state;
    const names = { seller: "Soumya", buyer: "Abhinav" };
    const buyer = summaryText(s, "bn-IN", "buyer", names, true)!;
    expect(buyer).toMatch(/^\*Soumya-এর তরফ থেকে ডিলের সারাংশ\*/);
    expect(buyer).toMatch(/₹87,320/);
    expect(buyer).toMatch(/অর্ডার পাকা করতে 1, কিছু বদলাতে 2 লিখে পাঠান।$/);
    expect(buyer).not.toMatch(/নিশ্চিত করছেন\?/);
    const seller = summaryText(s, "hi-IN", "seller", names, false)!;
    expect(seller).toMatch(/^Abhinav को सेतु ने यह भेजा:\n\n\*Soumya के साथ हुई बात \(अभी पक्की नहीं\)\*/);
  });

  it("is not sent when the terms are too incomplete to state", () => {
    let s: DealState = { ...createDeal(), rules: phoneRules({ freightPaidBy: "buyer" }) };
    s = say(s, "seller", { items: [item] });
    expect(summaryText(s, "bn-IN", "buyer", { seller: "S", buyer: "B" }, false)).toBeNull();
  });
});
