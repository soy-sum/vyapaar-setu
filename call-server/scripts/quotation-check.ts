// Writes the demo deal's quotation as PDFs, one per language, to a folder (no keys needed).
//   npm run quotation:check -- <folder> [languages...]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Quotation } from "@/lib/deal/quotation";
import type { LanguageCode } from "@/lib/languages";
import { quotationPdf } from "../src/quotation/pdf.js";

const [folder = ".", ...languages] = process.argv.slice(2);
const quotation: Quotation = {
  number: "VS-DEMO0001",
  confirmedAt: Date.UTC(2026, 11, 13, 6, 30),
  lines: [{ label: "E6013 2.5 mm", quantity: { amount: 50, unit: "box" }, price: { amount: 1480, unit: "per_box" }, amount: 74000, boxKg: 20 }],
  subtotal: 74000, gst: 13320, total: 87320,
  creditDays: 30, freightPaidBy: "buyer", deliveryDays: 7, gstMode: "extra",
} as Quotation;
for (const language of (languages.length ? languages : ["hi-IN", "bn-IN"]) as LanguageCode[]) {
  const pdf = await quotationPdf(quotation, language, { number: quotation.number, sellerName: "Soumya", buyerName: "Abhinav" });
  const file = join(folder, `quotation-${language}.pdf`);
  writeFileSync(file, pdf);
  console.log(file, pdf.length, "bytes");
}
