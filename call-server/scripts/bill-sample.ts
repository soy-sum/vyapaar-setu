// Writes sample bills (Bengali proforma, Hindi estimate) to the folder given, to look at by eye.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildBill } from "@/lib/finale/bill";
import type { Buyer, DealRow, Product, Seller } from "@/lib/finale/db";
import { billPdf } from "../src/quotation/pdf.js";

const out = process.argv[2] ?? ".";
const seller = { name: "Soumya", business_name: "Rathore Electrodes", city: "Ludhiana", state: "Punjab", gstin: "03ABCDE1234F1Z5", certifications: "ISO 9001:2015", bill_type: "tax_invoice", default_gst_rate: 18 } as Seller;
const buyer = { name: "Abhinav", company: "Abhinav Traders", city: "Kolkata", state: "West Bengal" } as Buyer;
const products = [{ name: "E6013", size_grade: "2.5", hsn_code: "8311", gst_rate: 18 }] as Product[];
const deal = { id: "abcdef12", credit_days: 30, terms: { lines: [{ product: "E6013", sizeMm: 2.5, quantity: { amount: 50, unit: "box" }, price: { amount: 1480, unit: "per_box" } }], terms: { creditDays: 30, freightPaidBy: "buyer", deliveryDays: 7, gst: "extra", paymentTerms: "credit", deliveryPlace: "Kolkata" }, validityDays: 7, gstType: "igst" } } as unknown as DealRow;
const proforma = buildBill({ deal, seller, buyer, products, billDate: "2026-12-10", note: "Bank: HDFC, A/c on request" });
writeFileSync(join(out, "bill-bn.pdf"), await billPdf(proforma, "bn-IN"));
writeFileSync(join(out, "bill-hi-estimate.pdf"), await billPdf({ ...proforma, kind: "estimate", number: "EST-ABCDEF-1" }, "hi-IN"));
console.log("written");
