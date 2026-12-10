// The quotation as a PDF, in one person's language. Built only from the confirmed deal
// (lib/deal/quotation.ts) and the app's own labels and templates, never from the LLM.
//
// Fonts are the app's bundled Noto/Inter subsets (@fontsource). Each subset covers one
// script, so text is split into runs: Indic letters in their Noto font, ₹ in Devanagari's,
// and Latin letters, digits and punctuation in Inter. pdfkit (fontkit) shapes the
// conjuncts; checked on 7 Dec 2026 with क्रेडिट, शर्तें, ক্রেডিট, চূড়ান্ত. fontkit crashes on
// common Gurmukhi words (ਕੋਟੇਸ਼ਨ, ਦਸੰਬਰ) in this subset's above-base mark lookup, so Gurmukhi
// runs are laid out without "abvm"; the other mark features stay on. pdfkit keeps the first
// run's settings for a whole continued line, so a Punjabi document applies it to every run
// (it holds only Gurmukhi and Latin). Hindi and Bengali keep full mark positioning.

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import PDFDocument from "pdfkit";
import { formatINR } from "@/lib/deal/format";
import { renderPacking, renderSum, renderTerm } from "@/lib/deal/lines";
import type { Quotation } from "@/lib/deal/quotation";
import { LABELS } from "@/lib/i18n/labels";
import { fill } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";

const require = createRequire(import.meta.url);
const fontFile = (pkg: string, file: string) => join(dirname(require.resolve(`@fontsource/${pkg}/package.json`)), "files", file);

const FONTS = {
  latin: fontFile("inter", "inter-latin-400-normal.woff"),
  latinBold: fontFile("inter", "inter-latin-700-normal.woff"),
  deva: fontFile("noto-sans-devanagari", "noto-sans-devanagari-devanagari-400-normal.woff"),
  beng: fontFile("noto-sans-bengali", "noto-sans-bengali-bengali-400-normal.woff"),
  guru: fontFile("noto-sans-gurmukhi", "noto-sans-gurmukhi-gurmukhi-400-normal.woff"),
  knda: fontFile("noto-sans-kannada", "noto-sans-kannada-kannada-400-normal.woff"),
} as const;
type FontName = keyof typeof FONTS;

function fontFor(char: string, bold: boolean): FontName | null {
  if (/\p{Script=Devanagari}|₹/u.test(char)) return "deva";
  if (/\p{Script=Bengali}/u.test(char)) return "beng";
  if (/\p{Script=Gurmukhi}/u.test(char)) return "guru";
  if (/\p{Script=Kannada}/u.test(char)) return "knda";
  // Spaces and joiners stay with the run they are in, so words are not split.
  if (/[\s‌‍]/u.test(char)) return null;
  return bold ? "latinBold" : "latin";
}

/** Splits text into runs that one font can draw. */
export function fontRuns(text: string, bold = false): { font: FontName; text: string }[] {
  const runs: { font: FontName; text: string }[] = [];
  for (const char of text) {
    const font = fontFor(char, bold) ?? runs.at(-1)?.font ?? (bold ? "latinBold" : "latin");
    const last = runs.at(-1);
    if (last && last.font === font) last.text += char;
    else runs.push({ font, text: char });
  }
  return runs;
}

export interface QuotationMeta {
  number: string;
  sellerName: string;
  buyerName: string;
}

export function quotationPdf(quotation: Quotation, language: LanguageCode, meta: QuotationMeta): Promise<Buffer> {
  const labels = LABELS[language];
  const doc = new PDFDocument({ size: "A4", margin: 48, info: { Title: `${labels.quotation} ${meta.number}`, Producer: "Vyapaar Setu" } });
  for (const [name, file] of Object.entries(FONTS)) doc.registerFont(name, file);
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const width = doc.page.width - 96;
  // A fresh object each time: fontkit fills in the features object it is given.
  const shaping = (_font: FontName) => (language === "pa-IN" ? { features: { abvm: false } as unknown as PDFKit.Mixins.OpenTypeFeatures[] } : {});
  const write = (text: string, options: { size?: number; bold?: boolean; color?: string; x?: number; y?: number; width?: number; align?: "left" | "right" } = {}) => {
    doc.fontSize(options.size ?? 11).fillColor(options.color ?? "#1a1a1a");
    const runs = fontRuns(text, options.bold);
    if (options.align === "right") {
      // pdfkit cannot right-align text that changes font midway, so place each run by hand.
      const widths = runs.map((run) => doc.font(run.font).widthOfString(run.text, shaping(run.font)));
      let x = (options.x ?? 48) + (options.width ?? width) - widths.reduce((a, b) => a + b, 0);
      const y = options.y ?? doc.y;
      runs.forEach((run, i) => {
        doc.font(run.font).text(run.text, x, y, { lineBreak: false, ...shaping(run.font) });
        x += widths[i];
      });
      doc.y = y + doc.currentLineHeight(true);
      return;
    }
    runs.forEach((run, i) => {
      doc.font(run.font);
      const last = i === runs.length - 1;
      if (i === 0 && options.x !== undefined) doc.text(run.text, options.x, options.y, { width: options.width, continued: !last, ...shaping(run.font) });
      else doc.text(run.text, { width: options.width, continued: !last, ...shaping(run.font) });
    });
  };
  const rule = () => {
    doc.moveDown(0.4);
    doc.moveTo(48, doc.y).lineTo(48 + width, doc.y).strokeColor("#d9d9d9").lineWidth(1).stroke();
    doc.moveDown(0.5);
  };
  const row = (left: string, right: string, options: { bold?: boolean; size?: number } = {}) => {
    const y = doc.y;
    write(left, { ...options, x: 48, y, width: width * 0.62 });
    const after = doc.y;
    write(right, { ...options, x: 48 + width * 0.62, y, width: width * 0.38, align: "right" });
    doc.y = Math.max(after, doc.y);
    doc.x = 48;
  };

  const date = new Intl.DateTimeFormat(`${language}-u-nu-latn`, { day: "numeric", month: "long", year: "numeric" }).format(quotation.confirmedAt);
  write(`${labels.quotation} ${meta.number}`, { size: 20, bold: true });
  write(date, { color: "#555555" });
  doc.moveDown(0.6);
  write(`${labels.seller}: ${meta.sellerName}`);
  write(`${labels.buyer}: ${meta.buyerName}`);
  rule();

  for (const line of quotation.lines) {
    row(line.label, formatINR(line.amount), { bold: true });
    write(renderSum(line.quantity, line.price, line.boxKg, language), { color: "#444444", x: 48, width });
    const packing = renderPacking(line.quantity, line.boxKg, language);
    if (packing) write(packing, { color: "#666666", size: 10, x: 48, width });
    doc.moveDown(0.4);
  }
  rule();
  row(labels.subtotal, formatINR(quotation.subtotal));
  row(quotation.gstMode === "inclusive" ? labels.gstIncluded : labels.gst, formatINR(quotation.gst));
  doc.moveDown(0.2);
  row(labels.total, formatINR(quotation.total), { bold: true, size: 15 });
  rule();
  const payment = quotation.paymentTerms === "advance" || quotation.paymentTerms === "on_delivery" ? renderTerm("paymentTerms", quotation.paymentTerms, language) : renderTerm("creditDays", quotation.creditDays, language);
  write(payment, { x: 48, width });
  write(renderTerm("freightPaidBy", quotation.freightPaidBy, language), { x: 48, width });
  const delivery = renderTerm("deliveryDays", quotation.deliveryDays, language);
  write(quotation.deliveryPlace ? `${delivery}, ${quotation.deliveryPlace}` : delivery, { x: 48, width });
  doc.moveDown(0.8);
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(quotation.confirmedAt);
  write(fill(labels.confirmedAt, { time }), { color: "#555555", size: 10, x: 48, width });
  write("Vyapaar Setu", { color: "#999999", size: 9, x: 48, width });
  doc.end();
  return done;
}
