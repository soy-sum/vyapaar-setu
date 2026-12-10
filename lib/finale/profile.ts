// The seller's business details for bills and her call defaults (SPEC-phone-calls 14.2, 14.5),
// checked on the server. Only the fields that were sent change; an empty text clears it.

import { invalid } from "./api";
import type { Seller } from "./db";
import { GST_RATES } from "./products";

/** 15 characters: state code, PAN, entity number, Z, check character. */
export const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

type BusinessFields = Pick<Seller, "business_name" | "gstin" | "certifications" | "bill_type" | "default_gst_rate" | "default_freight_payer" | "default_validity_days">;

export function readBusiness(body: Record<string, unknown>): Partial<BusinessFields> {
  const out: Partial<BusinessFields> = {};
  const text = (key: string, max: number) => (typeof body[key] === "string" ? (body[key] as string).trim().slice(0, max) || null : undefined);
  const business = text("business_name", 80);
  if (business !== undefined) out.business_name = business;
  const certifications = text("certifications", 200);
  if (certifications !== undefined) out.certifications = certifications;
  if (typeof body.gstin === "string") {
    const gstin = body.gstin.replace(/\s/g, "").toUpperCase();
    if (gstin && !GSTIN.test(gstin)) throw invalid("GSTIN: 15 characters, like 03ABCDE1234F1Z5.");
    out.gstin = gstin || null;
  }
  if (body.bill_type !== undefined) {
    if (body.bill_type !== "tax_invoice" && body.bill_type !== "estimate") throw invalid("Bill type: proforma invoice or estimate.");
    out.bill_type = body.bill_type;
  }
  if (body.default_gst_rate !== undefined) {
    const rate = Number(body.default_gst_rate);
    if (!GST_RATES.includes(rate)) throw invalid("GST rate: 0, 5, 12, 18 or 28 %.");
    out.default_gst_rate = rate;
  }
  if (body.default_freight_payer !== undefined) {
    if (body.default_freight_payer !== "buyer" && body.default_freight_payer !== "seller") throw invalid("Freight: paid by the buyer or by you.");
    out.default_freight_payer = body.default_freight_payer;
  }
  if (body.default_validity_days !== undefined) {
    const days = Number(body.default_validity_days);
    if (!Number.isInteger(days) || days < 1 || days > 90) throw invalid("Quotes valid for 1 to 90 days.");
    out.default_validity_days = days;
  }
  return out;
}
