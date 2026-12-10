// IGST or CGST + SGST (SPEC-phone-calls 14.5): a sale within one state splits GST into central
// and state halves; a sale across states is integrated GST. Decided from the seller's and the
// buyer's state on their profiles. Without both, documents just say "GST".

export const STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir",
  "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya",
  "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal",
] as const;
export type IndianState = (typeof STATES)[number];

export const isState = (value: unknown): value is IndianState => STATES.includes(value as IndianState);

export type GstType = "igst" | "cgst_sgst";

export function gstType(sellerState: string | null | undefined, buyerState: string | null | undefined): GstType | null {
  if (!isState(sellerState) || !isState(buyerState)) return null;
  return sellerState === buyerState ? "cgst_sgst" : "igst";
}

/** The GST amount as the documents show it: IGST whole, or CGST and SGST in two equal halves (paise). */
export function splitGst(gstPaise: number, type: GstType | null): { igst?: number; cgst?: number; sgst?: number; gst?: number } {
  if (type === "igst") return { igst: gstPaise };
  if (type === "cgst_sgst") {
    const cgst = Math.round(gstPaise / 2);
    return { cgst, sgst: gstPaise - cgst };
  }
  return { gst: gstPaise };
}
