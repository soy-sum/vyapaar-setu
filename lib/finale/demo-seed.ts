// "Reset demo" (13 Dec): puts the seller app back to the demo's starting point between mentors.
// Restores the profile (the seller's own name, phone and language are kept), the three products,
// the demo buyer's details (his phone is kept), and two past deals with him; clears every other
// deal with its calls, transcripts and bills. Server only. Values here are demo data, not keys.

import { dueDate } from "./deal-status";
import { DEMO_SELLER_ID, toPaise, type Db } from "./db";

export const DEMO_BUYER_NAME = process.env.DEMO_BUYER_NAME?.trim() || "Ram";

const PRODUCTS = [
  { name: "E6013", size_grade: "2.5", floor: 1420, list: 1500 },
  { name: "E6013", size_grade: "3.15", floor: 1400, list: 1450 },
  { name: "E7018", size_grade: "3.15", floor: 2280, list: 2400 },
];

/** YYYY-MM-DD, `days` from today (negative: the past). */
const day = (days: number, now = new Date()) => {
  const d = new Date(now);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

function pastTerms(product: string, sizeMm: number, boxes: number, rate: number, creditDays: number) {
  const subtotal = boxes * rate;
  const gst = Math.round(subtotal * 0.18 * 100) / 100;
  return {
    phase: "confirmed",
    lines: [{ product, sizeMm, quantity: { amount: boxes, unit: "box" }, price: { amount: rate, unit: "per_box" } }],
    terms: { creditDays, freightPaidBy: "buyer", deliveryDays: 7, gst: "extra", paymentTerms: "credit", deliveryPlace: "Kolkata" },
    creditDays,
    stillToAgree: [],
    validityDays: 7,
    gstType: "igst",
    totals: { subtotal, gst, total: subtotal + gst },
  };
}

export class ResetError extends Error {
  constructor(readonly code: "NO_DEMO_BUYER") {
    super(code);
  }
}

export async function resetDemo(db: Db, now = new Date()): Promise<{ products: number; deals: number; buyer: string }> {
  const buyers = await db.buyers();
  const buyer = buyers.find((b) => b.name.trim().toLowerCase() === DEMO_BUYER_NAME.toLowerCase());
  if (!buyer) throw new ResetError("NO_DEMO_BUYER");

  await db.updateSeller({
    business_name: "Rathore Electrodes",
    city: "Ludhiana",
    state: "Punjab",
    gstin: "03ABCDE1234F1Z5",
    certifications: "ISO 9001:2015 · BIS IS 814",
    bill_type: "tax_invoice",
    default_gst_rate: 18,
    default_freight_payer: "buyer",
    default_validity_days: 7,
  });

  await db.deleteProducts();
  for (const p of PRODUCTS) {
    await db.addProduct({
      name: p.name, size_grade: p.size_grade, unit: "box", box_weight_kg: 20,
      floor_price_paise: toPaise(p.floor), list_price_paise: toPaise(p.list), hsn_code: "8311", gst_rate: 18,
    });
  }

  await db.updateBuyer(buyer.id, { city: "Kolkata", state: "West Bengal", company: `${buyer.name} Traders`, language: "bn-IN", language_confirmed: true });

  // Every deal goes, with its calls, transcripts and documents.
  await db.deleteDeals();
  const paidBill = day(-40, now);
  const openBill = day(-20, now);
  await db.seedDeal({
    seller_id: DEMO_SELLER_ID, buyer_id: buyer.id, title: "E6013 2.5 mm · 40 box", status: "paid",
    terms: pastTerms("E6013", 2.5, 40, 1460, 30), still_to_agree: [], credit_days: 30,
    bill_date: paidBill, due_date: dueDate(paidBill, 30), paid_at: new Date(Date.parse(`${day(-6, now)}T10:00:00Z`)).toISOString(),
  });
  await db.seedDeal({
    seller_id: DEMO_SELLER_ID, buyer_id: buyer.id, title: "E7018 3.15 mm · 20 box", status: "bill_sent",
    terms: pastTerms("E7018", 3.15, 20, 2350, 15), still_to_agree: [], credit_days: 15,
    bill_date: openBill, due_date: dueDate(openBill, 15), paid_at: null,
  });
  return { products: PRODUCTS.length, deals: 2, buyer: buyer.name };
}
