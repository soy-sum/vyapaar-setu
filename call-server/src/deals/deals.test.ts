// M6.4: summary after the call, the buyer's WhatsApp taps, and the bill.
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { Buyer, Db, DealRow, DocumentRow, Product, Seller } from "@/lib/finale/db";
import { silentLog } from "../log.js";
import { createCallServer } from "../server.js";
import type { SendResult, WhatsApp } from "../quotation/whatsapp.js";
import { billPdf } from "../quotation/pdf.js";
import { draftBill, DealActionError, remind, sendBill } from "./bill.js";
import { buttonReplies, handleReply, handleTextReply, validSignature } from "./replies.js";
import { replyId, sendSummary } from "./summary.js";

const SELLER = { id: "s1", name: "Soumya", phone: "+919800000001", language: "hi-IN", business_name: "Rathore Electrodes", city: "Ludhiana", state: "Punjab", gstin: "03ABCDE1234F1Z5", bill_type: "tax_invoice", default_gst_rate: 18, default_validity_days: 7 } as Seller;
const BUYER = { id: "b1", seller_id: "s1", name: "Abhinav", phone: "9800000002", language: "bn-IN", language_confirmed: true, company: "Abhinav Traders", city: "Kolkata", state: "West Bengal" } as Buyer;
const PRODUCTS = [{ id: "p1", seller_id: "s1", name: "E6013", size_grade: "2.5", unit: "box", hsn_code: "8311", gst_rate: 18 } as Product];
const TERMS = {
  phase: "confirmed",
  lines: [{ product: "E6013", sizeMm: 2.5, quantity: { amount: 50, unit: "box" }, price: { amount: 1480, unit: "per_box" } }],
  terms: { creditDays: 30, freightPaidBy: "buyer", deliveryDays: 7, gst: "extra", paymentTerms: "credit", deliveryPlace: "Kolkata" },
  creditDays: 30, validityDays: 7, gstType: "igst", totals: { subtotal: 74000, gst: 13320, total: 87320 },
};

class MemDb {
  rows = new Map<string, DealRow>();
  docs: DocumentRow[] = [];
  uploads: string[] = [];
  constructor(status: DealRow["status"] = "agreed_on_call") {
    this.rows.set("d1", { id: "d1", seller_id: "s1", buyer_id: "b1", title: "E6013", status, terms: TERMS, still_to_agree: [], credit_days: 30, bill_date: null, due_date: null, paid_at: null, created_at: "", updated_at: "" });
  }
  async deal(id: string) { const d = this.rows.get(id); if (!d) throw new Error("NOT_FOUND"); return d; }
  async updateDeal(id: string, patch: Partial<DealRow>) { const d = { ...(await this.deal(id)), ...patch }; this.rows.set(id, d); return d; }
  async seller() { return SELLER; }
  async buyer() { return BUYER; }
  async buyers() { return [BUYER]; }
  async deals() { return [...this.rows.values()]; }
  async products() { return PRODUCTS; }
  async documents() { return this.docs; }
  async document(id: string) { const d = this.docs.find((x) => x.id === id); if (!d) throw new Error("NOT_FOUND"); return d; }
  async addDocument(row: Omit<DocumentRow, "id" | "created_at" | "buyer_reply" | "replied_at">) { const d = { ...row, id: `doc-0000${this.docs.length + 1}`, created_at: "", buyer_reply: null, replied_at: null } as DocumentRow; this.docs.push(d); return d; }
  async updateDocument(id: string, patch: Partial<DocumentRow>) { const d = await this.document(id); Object.assign(d, patch); return d; }
  async upload(path: string) { this.uploads.push(path); }
}

class FakeWhatsApp {
  sent: { to: string; kind: string; text: string; buttons?: { id: string; title: string }[] }[] = [];
  ok = (): SendResult => ({ ok: true, messageId: `wamid.${this.sent.length}` });
  async sendText(to: string, text: string) { this.sent.push({ to, kind: "text", text }); return this.ok(); }
  readonly provider = "meta" as const;
  async sendChoice(to: string, text: string, buttons: { id: string; title: string }[]) { this.sent.push({ to, kind: "buttons", text, buttons }); return this.ok(); }
  async sendPdf(to: string, _pdf: Buffer, filename: string, caption: string) { this.sent.push({ to, kind: "pdf", text: `${filename} ${caption}` }); return this.ok(); }
}

async function confirmedState() {
  const { processTurn, requestClose, createDeal } = await import("@/lib/deal/engine");
  const ext = (over: object) => ({
    transcript_clean: "x", translation: "x", translation_english: "x", intent: "offer", items: [],
    terms: { credit_days: null, freight_paid_by: null, delivery_days: null, gst: null, payment_terms: null, delivery_place: null }, llm_confidence: 1, notes: "", numbers: "checked", ...over,
  });
  const item = { product_code: "E6013", size_mm: 2.5, quantity: 50, quantity_unit: "box", price: 1480, price_unit: "per_box", raw_number_text: "" };
  let deal = processTurn(createDeal(), { id: "1", party: "seller", at: 0, extraction: ext({ items: [item], terms: { credit_days: 30, freight_paid_by: "buyer", delivery_days: 7, gst: "extra", payment_terms: null, delivery_place: null } }) as never }).state;
  deal = requestClose(deal, "buyer").state;
  for (const party of ["seller", "buyer"] as const) deal = processTurn(deal, { id: party, party, at: 0, extraction: ext({ intent: "confirm_yes" }) as never }).state;
  return deal;
}

const people = { seller: { name: "Soumya", phone: SELLER.phone!, language: "hi-IN" as const }, buyer: { name: "Abhinav", phone: BUYER.phone, language: "bn-IN" as const } };

describe("summary after the call", () => {
  it("goes to the buyer in Bengali with two buttons, a copy to the seller in Hindi; the deal becomes summary_sent", async () => {
    const db = new MemDb();
    const wa = new FakeWhatsApp();
    const outcome = await sendSummary({ db: db as unknown as Db, deal: await db.deal("d1"), state: await confirmedState(), people, agreed: true, whatsapp: wa as unknown as WhatsApp, log: silentLog });
    expect(outcome?.status).toBe("summary_sent");
    const [toBuyer, toSeller] = wa.sent;
    expect(toBuyer).toMatchObject({ to: BUYER.phone, kind: "buttons" });
    expect(toBuyer.text).toMatch(/ডিলের সারাংশ[\s\S]*₹87,320[\s\S]*অর্ডার পাকা করতে 1, কিছু বদলাতে 2 লিখে পাঠান।$/);
    expect(toBuyer.buttons).toEqual([{ id: replyId("confirm", "doc-00001"), title: "অর্ডার পাকা করুন" }, { id: replyId("change", "doc-00001"), title: "কিছু বদলান" }]);
    expect(toSeller).toMatchObject({ to: SELLER.phone, kind: "text" });
    expect(toSeller.text).toMatch(/Abhinav को सेतु ने यह भेजा/);
    // Never the floor.
    expect(wa.sent.map((s) => s.text).join(" ")).not.toMatch(/floor|न्यूनतम/i);
    expect(db.docs.map((d) => [d.kind, d.recipient, d.sent_at !== null])).toEqual([["summary", "buyer", true], ["summary", "seller", true]]);
  });

  it("without WhatsApp the summary is kept but the deal stays agreed on call", async () => {
    const db = new MemDb();
    const outcome = await sendSummary({ db: db as unknown as Db, deal: await db.deal("d1"), state: await confirmedState(), people, agreed: true, whatsapp: null, log: silentLog });
    expect(outcome).toMatchObject({ status: "agreed_on_call", sent: { buyer: { ok: false, error: "WHATSAPP_NOT_SET" } } });
    expect(db.docs).toHaveLength(2);
  });
});

describe("the buyer's tap", () => {
  const secret = "app-secret";
  const tap = (id: string, from = "919800000002") => ({ entry: [{ changes: [{ value: { messages: [{ from, id: "wamid.in", type: "interactive", interactive: { type: "button_reply", button_reply: { id, title: "x" } } }] } }] }] });

  it("checks Meta's signature", () => {
    const body = JSON.stringify(tap("confirm:doc-00001"));
    const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    expect(validSignature(body, signature, secret)).toBe(true);
    expect(validSignature(body, signature, "other")).toBe(false);
    expect(validSignature(`${body} `, signature, secret)).toBe(false);
    expect(validSignature(body, undefined, secret)).toBe(false);
  });

  it("Confirm order moves the deal to order_confirmed, tells the seller the total, thanks the buyer; a second tap is ignored", async () => {
    const db = new MemDb("summary_sent");
    await db.addDocument({ deal_id: "d1", kind: "summary", version: 1, recipient: "buyer", lang: "bn-IN", text: "s", pdf_path: null, sent_at: "x", wa_message_id: "w" });
    const wa = new FakeWhatsApp();
    const [reply] = buttonReplies(tap("confirm:doc-00001"));
    expect(await handleReply({ db: db as unknown as Db, whatsapp: wa as unknown as WhatsApp, reply, log: silentLog })).toBe("confirmed");
    expect((await db.deal("d1")).status).toBe("order_confirmed");
    expect(db.docs[0]).toMatchObject({ buyer_reply: "confirm" });
    expect(wa.sent[0]).toMatchObject({ to: SELLER.phone, text: "Abhinav ने ऑर्डर पक्का किया: ₹87,320। सेतु में बिल देखकर भेजिए।" });
    expect(wa.sent[1]).toMatchObject({ to: BUYER.phone, text: "ধন্যবাদ। Soumya বিল পাঠাবেন।" });
    expect(await handleReply({ db: db as unknown as Db, whatsapp: wa as unknown as WhatsApp, reply, log: silentLog })).toBe("ignored");
  });

  it("Change something → changes_asked; a tap from another number, or an unknown id, is ignored", async () => {
    const db = new MemDb("summary_sent");
    await db.addDocument({ deal_id: "d1", kind: "summary", version: 1, recipient: "buyer", lang: "bn-IN", text: "s", pdf_path: null, sent_at: "x", wa_message_id: "w" });
    const run = (id: string, from?: string) => handleReply({ db: db as unknown as Db, whatsapp: null, reply: buttonReplies(tap(id, from))[0], log: silentLog });
    expect(await run("change:doc-00001", "919999999999")).toBe("ignored");
    expect(await run("hello")).toBe("ignored");
    expect(await run("change:doc-99999")).toBe("ignored");
    expect(await run("change:doc-00001")).toBe("change_asked");
    expect((await db.deal("d1")).status).toBe("changes_asked");
  });
});

describe("the bill", () => {
  it("is a proforma invoice with GSTIN, HSN and IGST; Send moves the deal to bill_sent with its due date", async () => {
    const db = new MemDb("order_confirmed");
    const { bill } = await draftBill(db as unknown as Db, "d1", { billDate: "2026-12-10" });
    expect(bill).toMatchObject({ kind: "proforma", number: "PI-D1-1", dueDate: "2027-01-09", taxable: 74000, gst: { igst: 13320 }, total: 87320, gstRate: 18 });
    expect(bill.lines[0]).toMatchObject({ hsn: "8311", amount: 74000 });

    const wa = new FakeWhatsApp();
    const result = await sendBill({ db: db as unknown as Db, whatsapp: wa as unknown as WhatsApp, dealId: "d1", options: { billDate: "2026-12-10" }, log: silentLog });
    expect(result).toMatchObject({ number: "PI-D1-1", dueDate: "2027-01-09", whatsapp: { buyer: { ok: true }, seller: { ok: true } } });
    expect(await db.deal("d1")).toMatchObject({ status: "bill_sent", bill_date: "2026-12-10", due_date: "2027-01-09" });
    expect(db.uploads).toEqual(["deals/d1/PI-D1-1-buyer-bn-IN.pdf", "deals/d1/PI-D1-1-seller-hi-IN.pdf"]);
    expect(wa.sent.map((s) => s.kind)).toEqual(["pdf", "pdf"]);
    expect(wa.sent[0].text).toMatch(/প্রোফর্মা ইনভয়েস PI-D1-1/);
  });

  it("is refused before the buyer confirms; a reminder needs a bill", async () => {
    const db = new MemDb("summary_sent");
    await expect(sendBill({ db: db as unknown as Db, whatsapp: null, dealId: "d1", log: silentLog })).rejects.toEqual(new DealActionError("NOT_CONFIRMED"));
    await expect(remind({ db: db as unknown as Db, whatsapp: null, dealId: "d1", log: silentLog })).rejects.toEqual(new DealActionError("NOT_BILLED"));
  });

  it("the reminder is polite and in the buyer's language", async () => {
    const db = new MemDb("order_confirmed");
    await sendBill({ db: db as unknown as Db, whatsapp: null, dealId: "d1", options: { billDate: "2026-12-10" }, log: silentLog });
    const wa = new FakeWhatsApp();
    const { text } = await remind({ db: db as unknown as Db, whatsapp: wa as unknown as WhatsApp, dealId: "d1", log: silentLog });
    expect(text).toMatch(/নমস্কার Abhinav.*Rathore Electrodes.*PI-D1-1.*₹87,320/);
    expect(wa.sent[0]).toMatchObject({ to: BUYER.phone, kind: "text" });
  });

  it("renders as a PDF in all six languages", async () => {
    const db = new MemDb("order_confirmed");
    const { bill } = await draftBill(db as unknown as Db, "d1");
    for (const language of ["en-IN", "hi-IN", "bn-IN", "pa-IN", "mr-IN", "kn-IN"] as const) {
      const pdf = await billPdf(bill, language);
      expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    }
  });
});

describe("webhook route", () => {
  const running: { close(): void }[] = [];
  afterEach(() => running.splice(0).forEach((s) => s.close()));
  async function start(env: NodeJS.ProcessEnv) {
    const { server } = createCallServer(silentLog, env, undefined, { db: null, whatsapp: null });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    running.push(server);
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/whatsapp/webhook`;
  }

  it("answers Meta's check only with the verify token, and takes only signed posts", async () => {
    expect((await fetch(await start({}))).status).toBe(503);
    const url = await start({ WHATSAPP_VERIFY_TOKEN: "verify-me", WHATSAPP_APP_SECRET: "app-secret" });
    const ok = await fetch(`${url}?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345`);
    expect([ok.status, await ok.text()]).toEqual([200, "12345"]);
    expect((await fetch(`${url}?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1`)).status).toBe(403);
    const body = JSON.stringify({ entry: [] });
    expect((await fetch(url, { method: "POST", body })).status).toBe(401);
    const signature = `sha256=${createHmac("sha256", "app-secret").update(body).digest("hex")}`;
    expect((await fetch(url, { method: "POST", body, headers: { "x-hub-signature-256": signature } })).status).toBe(200);
  });
});

describe("the buyer's text reply (Twilio)", () => {
  async function waitingDeal() {
    const db = new MemDb("summary_sent");
    await db.addDocument({ deal_id: "d1", kind: "summary", version: 1, recipient: "buyer", lang: "bn-IN", text: "s", pdf_path: null, sent_at: "x", wa_message_id: "w" });
    return db;
  }

  it("'হ্যাঁ' from the buyer's own number confirms his waiting summary; the seller hears about it", async () => {
    const db = await waitingDeal();
    const wa = new FakeWhatsApp();
    expect(await handleTextReply({ db: db as unknown as Db, whatsapp: wa as unknown as WhatsApp, from: "whatsapp:+919800000002", text: "হ্যাঁ", log: silentLog })).toBe("confirmed");
    expect((await db.deal("d1")).status).toBe("order_confirmed");
    expect(wa.sent.map((s) => s.to)).toEqual([SELLER.phone, BUYER.phone]);
  });

  it("2 asks for a change; another number, or nothing waiting, is ignored; unclear text gets a reminder", async () => {
    const db = await waitingDeal();
    const wa = new FakeWhatsApp();
    const reply = (from: string, text: string) => handleTextReply({ db: db as unknown as Db, whatsapp: wa as unknown as WhatsApp, from, text, log: silentLog });
    expect(await reply("whatsapp:+919999999999", "1")).toBe("ignored");
    expect(await reply("whatsapp:+919800000002", "kitna hua?")).toBe("ignored");
    expect(wa.sent.at(-1)).toMatchObject({ to: BUYER.phone, text: "অর্ডার পাকা করতে 1, কিছু বদলাতে 2 লিখে পাঠান।" });
    expect(await reply("whatsapp:+919800000002", "2")).toBe("change_asked");
    // Answered already (changes asked) — a second 2 changes nothing.
    expect(await reply("whatsapp:+919800000002", "2")).toBe("ignored");
    expect((await db.deal("d1")).status).toBe("changes_asked");
  });
});

describe("Retry for a summary or bill that did not go out", () => {
  it("sends the saved summary again, marks it sent, and moves the deal on", async () => {
    const { resendDocument } = await import("./resend.js");
    const db = new MemDb("agreed_on_call");
    const doc = await db.addDocument({ deal_id: "d1", kind: "summary", version: 1, recipient: "buyer", lang: "bn-IN", text: "সারাংশ", pdf_path: null, sent_at: null, wa_message_id: null });
    expect(await resendDocument({ db: db as unknown as Db, whatsapp: null, dealId: "d1", documentId: doc.id, log: silentLog })).toEqual({ whatsapp: { ok: false, error: "WHATSAPP_NOT_SET" } });
    const wa = new FakeWhatsApp();
    const result = await resendDocument({ db: db as unknown as Db, whatsapp: wa as unknown as WhatsApp, dealId: "d1", documentId: doc.id, log: silentLog });
    expect(result.whatsapp.ok).toBe(true);
    expect(wa.sent[0]).toMatchObject({ to: BUYER.phone, kind: "buttons", text: "সারাংশ" });
    expect(db.docs[0].sent_at).not.toBeNull();
    expect((await db.deal("d1")).status).toBe("summary_sent");
    // Already sent: nothing is sent twice.
    await resendDocument({ db: db as unknown as Db, whatsapp: wa as unknown as WhatsApp, dealId: "d1", documentId: doc.id, log: silentLog });
    expect(wa.sent).toHaveLength(1);
  });
});
