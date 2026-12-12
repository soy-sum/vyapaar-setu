// The bill after the buyer confirms (SPEC-phone-calls 14.7): a proforma invoice (GST-registered
// seller: GSTIN, HSN, tax split) or an estimate. Built only from the deal's agreed terms, the
// seller's profile and her products, never from the LLM. Pure; shared by the app (review) and
// the call server (PDF and WhatsApp). Money is worked out in paise, as the deal engine does.

import { lineLabel } from "@/lib/deal/lines";
import { catalogueFor, computeTotals, gstRateOf, lineTotal } from "@/lib/deal/pricing";
import type { FreightPayer, GstMode, GstRates, LineItem, PaymentTerms, Price, Quantity } from "@/lib/deal/types";
import { dueDate } from "./deal-status";
import { engineItemFor, type Buyer, type DealRow, type Product, type Seller } from "./db";
import { gstType as gstTypeOf, splitGst, type GstType } from "./gst";

export type BillKind = "proforma" | "estimate";

/** The deal's terms as saved at the end of a call (the call server's finalTerms, plus validity and GST type). */
export interface SavedTerms {
  lines: { product: string | null; sizeMm: number | null; quantity: Quantity | null; price: Price | null }[];
  terms: {
    creditDays: number | null;
    freightPaidBy: FreightPayer | null;
    deliveryDays: number | null;
    gst: GstMode | null;
    paymentTerms?: PaymentTerms | null;
    deliveryPlace?: string | null;
  };
  creditDays?: number | null;
  validityDays?: number;
  gstType?: GstType | null;
}

export interface BillLine {
  label: string;
  hsn: string | null;
  quantity: Quantity;
  price: Price;
  amount: number;
  gstRate: number;
  /** For "1 box = 20 kg" lines. */
  boxKg: number | null;
}

export interface Bill {
  kind: BillKind;
  number: string;
  billDate: string;
  /** null until the payment terms are known; advance is due on the bill date. */
  dueDate: string | null;
  seller: { name: string; business: string | null; city: string | null; state: string | null; gstin: string | null; certifications: string | null };
  buyer: { name: string; company: string | null; city: string | null; state: string | null };
  lines: BillLine[];
  /** In rupees. Taxable value excludes GST; with GST included in the rates it is taken out. */
  taxable: number;
  gstType: GstType | null;
  gst: { igst?: number; cgst?: number; sgst?: number; gst?: number };
  gstTotal: number;
  total: number;
  gstMode: GstMode;
  /** Percent, when every line has the same rate. */
  gstRate: number | null;
  payment: { terms: PaymentTerms | null; creditDays: number | null };
  delivery: { days: number | null; place: string | null };
  freightPaidBy: FreightPayer | null;
  validityDays: number;
  note: string;
}

export class BillError extends Error {
  constructor(readonly code: "NO_TERMS" | "LINE_INCOMPLETE") {
    super(code);
  }
}

export const billKindFor = (seller: Pick<Seller, "bill_type">): BillKind => (seller.bill_type === "tax_invoice" ? "proforma" : "estimate");

export const billNumber = (kind: BillKind, dealId: string, version: number) =>
  `${kind === "proforma" ? "PI" : "EST"}-${dealId.replace(/-/g, "").slice(0, 6).toUpperCase()}-${version}`;

/** Today's date in India, as YYYY-MM-DD. */
export const todayInIndia = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);

export function buildBill(input: {
  deal: Pick<DealRow, "id" | "terms" | "credit_days">;
  seller: Seller;
  buyer: Buyer;
  products: Product[];
  kind?: BillKind;
  billDate?: string;
  version?: number;
  note?: string;
}): Bill {
  const saved = input.deal.terms as SavedTerms | null;
  if (!saved?.lines?.length) throw new BillError("NO_TERMS");
  const kind = input.kind ?? billKindFor(input.seller);
  const billDate = input.billDate ?? todayInIndia();

  // HSN and GST rate per catalogue item, from the seller's products.
  const hsn: Record<string, string | null> = {};
  const rates: GstRates = {};
  for (const product of input.products) {
    const item = engineItemFor(product);
    if (!item) continue;
    hsn[item.id] = product.hsn_code ?? null;
    rates[item.id] = product.gst_rate ?? input.seller.default_gst_rate ?? 18;
  }

  const items: LineItem[] = saved.lines.map((line, i) => {
    if (!line.quantity?.unit || !line.price?.unit) throw new BillError("LINE_INCOMPLETE");
    return {
      id: `l${i + 1}`,
      product: line.product,
      sizeMm: line.sizeMm,
      quantity: { value: line.quantity, status: "confirmed" },
      price: { value: line.price, status: "confirmed" },
    };
  });
  const gstMode: GstMode = saved.terms.gst ?? "extra";
  const totals = computeTotals({ lines: items, terms: { gst: { value: gstMode, status: "confirmed" } } as never, gstRates: rates });
  if (!totals) throw new BillError("LINE_INCOMPLETE");
  const lineRates = items.map((line) => Math.round(gstRateOf(line, rates) * 10000) / 100);
  // The states as they are now (a buyer's state may be set after the call), else as saved.
  const gstType = gstTypeOf(input.seller.state, input.buyer.state) ?? saved.gstType ?? null;
  const gstPaise = Math.round(totals.gst * 100);
  const split = splitGst(gstPaise, gstType);
  const creditDays = input.deal.credit_days ?? saved.creditDays ?? null;

  return {
    kind,
    number: billNumber(kind, input.deal.id, input.version ?? 1),
    billDate,
    dueDate: creditDays === null ? null : dueDate(billDate, creditDays),
    seller: {
      name: input.seller.name,
      business: input.seller.business_name ?? null,
      city: input.seller.city ?? null,
      state: input.seller.state ?? null,
      gstin: input.seller.gstin ?? null,
      certifications: input.seller.certifications ?? null,
    },
    buyer: { name: input.buyer.name, company: input.buyer.company ?? null, city: input.buyer.city ?? null, state: input.buyer.state ?? null },
    lines: items.map((line, i) => ({
      label: lineLabel(line),
      hsn: (catalogueFor(line) && hsn[catalogueFor(line)!.id]) || null,
      quantity: line.quantity.value!,
      price: line.price.value!,
      amount: lineTotal(line)!,
      gstRate: lineRates[i],
      boxKg: catalogueFor(line)?.boxKg ?? null,
    })),
    taxable: gstMode === "inclusive" ? totals.subtotal - totals.gst : totals.subtotal,
    gstType,
    gst: Object.fromEntries(Object.entries(split).map(([k, v]) => [k, (v as number) / 100])),
    gstTotal: totals.gst,
    total: totals.total,
    gstMode,
    gstRate: new Set(lineRates).size === 1 ? lineRates[0] : null,
    payment: { terms: saved.terms.paymentTerms ?? null, creditDays },
    delivery: { days: saved.terms.deliveryDays, place: saved.terms.deliveryPlace ?? null },
    freightPaidBy: saved.terms.freightPaidBy,
    validityDays: saved.validityDays ?? input.seller.default_validity_days ?? 7,
    note: (input.note ?? "").trim().slice(0, 300),
  };
}

/** What a proforma invoice still lacks (the review screen says so before it is sent). */
export function billGaps(bill: Bill): string[] {
  const gaps: string[] = [];
  if (!bill.seller.business) gaps.push("Your business name");
  if (bill.kind === "proforma") {
    if (!bill.seller.gstin) gaps.push("Your GSTIN");
    if (bill.lines.some((line) => !line.hsn)) gaps.push("HSN code for each product");
    if (!bill.gstType) gaps.push("Your state and the buyer's state (for IGST or CGST + SGST)");
  }
  return gaps;
}
