import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Db, DbError, dbConfig, floorsFrom, type CallRow, type DealRow, type DocumentRow, type Product, type TurnRow } from "@/lib/finale/db";
import { CallSession } from "./call/session.js";
import { CallRecorder, callStatus, dealForCall, finalStatus, newDealTitle, titleFromTerms } from "./calls.js";
import { silentLog } from "./log.js";
import { deliverQuotation, quotationNumber } from "./quotation/send.js";
import { WhatsApp, waNumber, type WhatsAppConfig } from "./quotation/whatsapp.js";
import { createCallServer } from "./server.js";

const product = (over: Partial<Product>): Product => ({
  id: "p", seller_id: "s", name: "E6013", size_grade: "2.5", unit: "box", box_weight_kg: 20,
  floor_price_paise: 145000, list_price_paise: 150000, created_at: "", ...over,
});

describe("Supabase access", () => {
  it("is off without both settings, and placeholders count as unset", () => {
    expect(dbConfig({})).toBeNull();
    expect(dbConfig({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "your_key" })).toBeNull();
    expect(dbConfig({ SUPABASE_URL: "https://x.supabase.co/", SUPABASE_SERVICE_ROLE_KEY: "k" })).toEqual({ url: "https://x.supabase.co", key: "k" });
  });

  it("talks to the REST API with the service key, and maps errors without leaking it", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      void init;
      return new Response(JSON.stringify([{ id: "b1", name: "Abhinav" }]), { status: String(url).includes("buyers") ? 200 : 401 });
    });
    const db = new Db({ url: "https://x.supabase.co", key: "eyJ.service.jwt" }, fetchImpl as typeof fetch);
    expect(await db.buyer("b1")).toMatchObject({ name: "Abhinav" });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://x.supabase.co/rest/v1/buyers?id=eq.b1&select=*");
    expect(init!.headers).toMatchObject({ apikey: "eyJ.service.jwt", Authorization: "Bearer eyJ.service.jwt" });
    const error = await db.seller().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DbError);
    expect((error as DbError).code).toBe("DB_REJECTED");
    expect(String(error)).not.toContain("eyJ.service.jwt");
    // A newer secret key goes only in apikey.
    await new Db({ url: "https://x.supabase.co", key: "sb_secret_abc" }, fetchImpl as typeof fetch).buyer("b1");
    const headers = fetchImpl.mock.calls.at(-1)![1]!.headers as Record<string, string>;
    expect(headers.apikey).toBe("sb_secret_abc");
    expect(headers.Authorization).toBeUndefined();
  });

  it("turns the catalogue into the engine's floors, per box or per kg, skipping unknown products", () => {
    expect(floorsFrom([
      product({ floor_price_paise: 145000 }),
      product({ unit: "kg", floor_price_paise: 7200 }),
      product({ name: "e7018", size_grade: "3.15", floor_price_paise: 230000 }),
      product({ name: "E9999", floor_price_paise: 100 }),
    ])).toEqual({ "E6013-2.5": { per_box: 1450, per_kg: 72 }, "E7018-3.15": { per_box: 2300 } });
  });
});

describe("call status", () => {
  it("follows the call, then says how it ended", () => {
    expect(callStatus("dialing_buyer", "negotiating")).toBe("dialing_buyer");
    expect(callStatus("buyer_consent", "negotiating")).toBe("opening");
    expect(callStatus("listening", "negotiating")).toBe("in_call");
    expect(callStatus("speaking", "awaiting_confirmation")).toBe("read_back");
    expect(finalStatus("confirmed", true)).toBe("confirmed");
    expect(finalStatus("buyer_hung_up", true)).toBe("not_confirmed");
    expect(finalStatus("buyer_declined", false)).toBe("ended");
  });
});

/** An in-memory stand-in for Supabase. */
class FakeDb {
  turns: Omit<TurnRow, "id" | "created_at">[] = [];
  updates: Partial<CallRow>[] = [];
  dealUpdates: Partial<DealRow>[] = [];
  docs: Partial<DocumentRow>[] = [];
  buyerUpdates: unknown[] = [];
  uploads: { path: string; bytes: Uint8Array }[] = [];
  async addTurn(row: Omit<TurnRow, "id" | "created_at">) { this.turns.push(row); return null; }
  async updateCall(_id: string, patch: Partial<CallRow>) { this.updates.push(patch); return patch as CallRow; }
  async updateDeal(_id: string, patch: Partial<DealRow>) { this.dealUpdates.push(patch); return patch as DealRow; }
  async addDocument(row: Partial<DocumentRow>) { this.docs.push(row); return { id: `doc-${this.docs.length}`, ...row } as DocumentRow; }
  async documents() { return this.docs as DocumentRow[]; }
  async updateBuyer(_id: string, patch: unknown) { this.buyerUpdates.push(patch); return patch; }
  async upload(path: string, bytes: Uint8Array) { this.uploads.push({ path, bytes }); }
  async deal(id: string) { return { ...DEAL, id, ...Object.assign({}, ...this.dealUpdates) } as DealRow; }
  async updateDocument(_id: string, patch: Partial<DocumentRow>) { return patch as DocumentRow; }
}

const ROW = { id: "11111111-2222-3333-4444-555555555555", deal_id: "deal-1" } as CallRow;
const DEAL = { id: "deal-1", status: "drafting", title: "Abhinav · 10 Dec" } as DealRow;

describe("CallRecorder", () => {
  it("saves each record line in order, shared and seller-only, and the status as it changes", async () => {
    const db = new FakeDb();
    const recorder = new CallRecorder(db as unknown as Db, ROW, DEAL, silentLog);
    const hooks = recorder.hooks();
    hooks.record!({ seq: 1, speaker: "buyer", visibility: "shared", lang: "bn-IN", original: "ক", translated: "क", translatedLang: "hi-IN", at: "" });
    hooks.record!({ seq: 2, speaker: "agent1", visibility: "seller_only", lang: "hi-IN", original: "न्यूनतम", translated: null, translatedLang: null, at: "" });
    hooks.phase!("listening", "negotiating");
    hooks.phase!("speaking", "negotiating"); // same status, not saved again
    hooks.phase!("speaking", "awaiting_confirmation");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(db.turns.map((t) => [t.seq, t.speaker, t.visibility])).toEqual([[1, "buyer", "shared"], [2, "agent1", "seller_only"]]);
    expect(db.updates).toEqual([{ status: "in_call" }, { status: "read_back" }]);
  });

  it("a failed save is logged and does not stop later ones", async () => {
    const db = new FakeDb();
    let first = true;
    db.addTurn = async (row) => {
      if (first) { first = false; throw new Error("boom"); }
      db.turns.push(row);
      return null;
    };
    const hooks = new CallRecorder(db as unknown as Db, ROW, DEAL, silentLog).hooks();
    hooks.record!({ seq: 1, speaker: "seller", visibility: "shared", lang: "hi-IN", original: "a", translated: null, translatedLang: null, at: "" });
    hooks.record!({ seq: 2, speaker: "seller", visibility: "shared", lang: "hi-IN", original: "b", translated: null, translatedLang: null, at: "" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(db.turns.map((t) => t.seq)).toEqual([2]);
  });
});

/** A confirmed demo deal, built by the real engine. */
async function confirmedDeal() {
  const { processTurn, requestClose, createDeal } = await import("@/lib/deal/engine");
  const ext = (over: object) => ({
    transcript_clean: "x", translation: "x", translation_english: "x", intent: "offer", items: [],
    terms: { credit_days: null, freight_paid_by: null, delivery_days: null, gst: null, payment_terms: null, delivery_place: null }, llm_confidence: 1, notes: "", numbers: "checked", ...over,
  });
  const item = { product_code: "E6013", size_mm: 2.5, quantity: 50, quantity_unit: "box", price: 1480, price_unit: "per_box", raw_number_text: "" };
  let deal = processTurn(createDeal(), { id: "1", party: "seller", at: 0, extraction: ext({ items: [item], terms: { credit_days: 30, freight_paid_by: "buyer", delivery_days: 7, gst: null, payment_terms: null, delivery_place: null } }) as never }).state;
  deal = requestClose(deal, "buyer").state;
  for (const party of ["seller", "buyer"] as const) deal = processTurn(deal, { id: party, party, at: 0, extraction: ext({ intent: "confirm_yes" }) as never }).state;
  expect(deal.phase).toBe("confirmed");
  return deal;
}

describe("quotation delivery", () => {
  const people = {
    seller: { name: "Soumya", phone: "+919800000001", language: "hi-IN" as const },
    buyer: { name: "Abhinav", phone: "9800000002", language: "bn-IN" as const },
  };

  it("makes a PDF in each person's language, stores both, and sends each their own", async () => {
    const db = new FakeDb();
    const sent: { to: string; pdf: Buffer; filename: string; caption: string }[] = [];
    const whatsapp = { sendPdf: async (to: string, pdf: Buffer, filename: string, caption: string) => (sent.push({ to, pdf, filename, caption }), { ok: true as const, messageId: "m" }) };
    const record = await deliverQuotation({ deal: await confirmedDeal(), callId: ROW.id, people, db: db as unknown as Db, whatsapp: whatsapp as unknown as WhatsApp, log: silentLog });
    expect(record.number).toBe("VS-11111111");
    expect(record.total).toBe(87320); // 50 × 1,480 + 18% GST
    expect(db.uploads.map((u) => u.path)).toEqual([`${ROW.id}/seller-hi-IN.pdf`, `${ROW.id}/buyer-bn-IN.pdf`]);
    expect(sent.map((s) => [s.to, s.filename, s.caption])).toEqual([
      ["+919800000001", "Quotation_VS-11111111_hi-IN.pdf", "कोटेशन VS-11111111"],
      ["9800000002", "Quotation_VS-11111111_bn-IN.pdf", "কোটেশন VS-11111111"],
    ]);
    for (const s of sent) expect(s.pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(record.whatsapp.seller).toEqual({ ok: true, messageId: "m" });
  });

  it("still makes the PDFs when WhatsApp is not set, and says so", async () => {
    const db = new FakeDb();
    const record = await deliverQuotation({ deal: await confirmedDeal(), callId: ROW.id, people, db: db as unknown as Db, whatsapp: null, log: silentLog });
    expect(db.uploads).toHaveLength(2);
    expect(record.whatsapp.buyer).toEqual({ ok: false, error: "WHATSAPP_NOT_SET" });
    expect(quotationNumber("abc-def-1234567")).toBe("VS-ABCDEF12");
  });
});

describe("WhatsApp", () => {
  const config: WhatsAppConfig = { token: "tok", phoneNumberId: "123", version: "v26.0" };

  it("uses country-code numbers without +, and a template when one is set", () => {
    expect(waNumber("+91 98000 00001")).toBe("919800000001");
    expect(waNumber("9800000002")).toBe("919800000002");
    const plain = new WhatsApp(config, silentLog).messageBody("9800000002", "media1", "q.pdf", "caption");
    expect(plain).toMatchObject({ type: "document", document: { id: "media1", filename: "q.pdf", caption: "caption" } });
    const templated = new WhatsApp({ ...config, template: { name: "quotation", language: "en" } }, silentLog).messageBody("9800000002", "media1", "q.pdf", "c");
    expect(templated).toMatchObject({ type: "template", template: { name: "quotation", components: [{ type: "header", parameters: [{ type: "document", document: { id: "media1" } }] }] } });
  });

  it("uploads, sends, and reports a closed 24-hour window instead of failing the call", async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      calls.push(String(url));
      if (String(url).endsWith("/media")) return new Response(JSON.stringify({ id: "media1" }));
      return new Response(JSON.stringify({ error: { code: 131047, message: "Re-engagement message" } }), { status: 400 });
    });
    const result = await new WhatsApp(config, silentLog, fetchImpl as typeof fetch).sendPdf("9800000002", Buffer.from("%PDF-"), "q.pdf", "c");
    expect(calls).toEqual(["https://graph.facebook.com/v26.0/123/media", "https://graph.facebook.com/v26.0/123/messages"]);
    expect(result).toEqual({ ok: false, error: "WA_SEND_400_131047" });
  });
});

describe("POST /calls/start with a buyer id", () => {
  const running: { close: () => void }[] = [];
  afterEach(() => running.splice(0).forEach((s) => s.close()));
  const env = { EXOTEL_SID: "a", EXOTEL_API_KEY: "k", EXOTEL_API_TOKEN: "t", EXOTEL_SUBDOMAIN: "api.exotel.com", EXOPHONE: "080", EXOTEL_APP_ID: "1", PUBLIC_HOST: "x.example", WEBHOOK_SECRET: "tok" };
  const speech = { listen: () => ({ send() {}, close() {} }), voice: () => ({ speak: async () => {}, close() {} }), phrase: async () => Buffer.alloc(0) };
  const interpreter = { extract: async () => { throw new Error("unused"); } };

  async function start(db: unknown) {
    const { ExotelAdapter } = await import("./exotel/adapter.js");
    const phone = new ExotelAdapter(silentLog, env, async () => new Response(JSON.stringify({ Call: { Sid: "CA1" } })));
    const { server, sessions } = createCallServer(silentLog, env, phone, { speech, interpreter, db: db as Db | null, whatsapp: null });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    running.push(server);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const post = (body: unknown) => fetch(`${base}/calls/start`, { method: "POST", headers: { "x-webhook-secret": "tok" }, body: JSON.stringify(body) });
    return { post, sessions };
  }

  it("needs Supabase", async () => {
    const { post } = await start(null);
    const res = await post({ buyerId: "b1" });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "KEY_NOT_SET", missing: ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] });
  });

  it("loads both people and the seller's floors, starts a new deal, and creates the call's row", async () => {
    const created: unknown[] = [];
    const deals: unknown[] = [];
    const db = {
      createDeal: async (row: object) => (deals.push(row), { id: "deal-1", status: "drafting", ...row }),
      seller: async () => ({ id: "s", name: "Soumya", phone: "+919800000001", language: "hi-IN" }),
      buyer: async () => ({ id: "b1", seller_id: "00000000-0000-4000-8000-000000000001", name: "Abhinav", phone: "+919800000002", language: "bn-IN" }),
      products: async () => [product({ floor_price_paise: 145000 })],
      createCall: async (row: unknown) => (created.push(row), { id: "call-1", ...(row as object) }),
      updateCall: async () => ({}),
      addTurn: async () => null,
    };
    const { post, sessions } = await start(db);
    const res = await post({ buyerId: "b1" });
    const body = (await res.json()) as { id: string; callId: string; dealId: string };
    expect(body).toMatchObject({ callId: "call-1", dealId: "deal-1" });
    expect(deals).toEqual([{ seller_id: "00000000-0000-4000-8000-000000000001", buyer_id: "b1", title: expect.stringMatching(/^Abhinav · \d{1,2} \w{3}$/) }]);
    expect(created).toEqual([{ deal_id: "deal-1", seller_id: "00000000-0000-4000-8000-000000000001", buyer_id: "b1", path: "phone", session_id: body.id, status: "dialing_seller" }]);
    const session = sessions.get(body.id) as CallSession;
    expect(session.desk.deal.floors).toEqual({ "E6013-2.5": { per_box: 1450 } });
    expect(session.buyer).toMatchObject({ name: "Abhinav", language: "bn-IN" });
  });

  it("refuses when the seller has no phone yet", async () => {
    const db = {
      seller: async () => ({ id: "s", name: "Soumya", phone: null, language: "hi-IN" }),
      buyer: async () => ({ id: "b1", seller_id: "00000000-0000-4000-8000-000000000001", name: "A", phone: "+919800000002", language: "bn-IN" }),
      products: async () => [],
    };
    const { post } = await start(db);
    const res = await post({ buyerId: "b1" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "SELLER_PHONE_NOT_SET" });
  });
});

/** A finished call's summary, as CallSession.summary() gives it. */
function finished(consent: boolean, lines: unknown[] = [], creditDays: number | null = null) {
  return {
    summary: () => ({
      buyer: { consent, language: "bn-IN" },
      deal: {
        phase: "negotiating", lines, totals: null,
        terms: { creditDays, freightPaidBy: null, deliveryDays: null, gst: null, paymentTerms: null, deliveryPlace: null },
        creditDays, stillToAgree: [{ term: "gst" }], skipped: [], changes: [],
      },
    }),
  } as unknown as CallSession;
}

describe("deals (M6.1)", () => {
  const line = { product: "E6013", sizeMm: 2.5, quantity: { amount: 50, unit: "box" }, price: { amount: 1480, unit: "per_box" } };

  it("a call's end saves the deal's terms, credit days and a title from its first product", async () => {
    const db = new FakeDb();
    await new CallRecorder(db as unknown as Db, ROW, DEAL, silentLog).finish(finished(true, [line], 30), "buyer_hung_up", null, "b1");
    expect(db.updates[0]).toMatchObject({ status: "not_confirmed", end_reason: "buyer_hung_up" });
    expect(db.dealUpdates).toEqual([{
      terms: expect.objectContaining({ lines: [line], validityDays: 7, gstType: null }),
      still_to_agree: [{ term: "gst" }],
      credit_days: 30,
      title: "E6013 2.5 mm · 50 box",
    }]);
    expect(db.buyerUpdates).toEqual([{ language: "bn-IN", language_confirmed: true }]);
  });

  it("a call where nothing was agreed leaves the deal alone", async () => {
    const db = new FakeDb();
    await new CallRecorder(db as unknown as Db, ROW, DEAL, silentLog).finish(finished(false), "buyer_no_answer", null, "b1");
    expect(db.dealUpdates).toEqual([]);
  });

  it("both saying yes moves the deal to agreed on call, only by the status rules", async () => {
    const db = new FakeDb();
    db.upload = async () => {};
    const session = { ...finished(true, [line], 30), seller: { name: "S", phone: "", language: "hi-IN" }, buyer: { name: "B", phone: "", language: "bn-IN" }, desk: { deal: await confirmedDeal() } } as unknown as CallSession;
    await new CallRecorder(db as unknown as Db, ROW, DEAL, silentLog).finish(session, "confirmed", null, "b1");
    expect(db.dealUpdates[0]).toMatchObject({ status: "agreed_on_call" });
    // M6.4: a WhatsApp summary for each side (no PDF until the bill).
    expect(db.docs.map((d) => [d.kind, d.recipient, d.lang])).toEqual([["summary", "buyer", "bn-IN"], ["summary", "seller", "hi-IN"]]);
    expect(db.docs[0].text).toMatch(/অর্ডার পাকা করতে 1, কিছু বদলাতে 2/);
    // A deal already past drafting is not moved back by another yes.
    const later = new FakeDb();
    later.upload = async () => {};
    await new CallRecorder(later as unknown as Db, ROW, { ...DEAL, status: "summary_sent" } as DealRow, silentLog).finish(session, "confirmed", null, "b1");
    expect(later.dealUpdates[0]).not.toHaveProperty("status");
  });

  it("titles deals by product, or by buyer and date until a product is agreed", () => {
    expect(titleFromTerms({ lines: [line, line] })).toBe("E6013 2.5 mm · 50 box + 1 more");
    expect(titleFromTerms({ lines: [{ product: null, sizeMm: null, quantity: null }] })).toBeNull();
    expect(newDealTitle("Ram", new Date("2026-12-10T06:00:00Z"))).toBe("Ram · 10 Dec");
  });

  it("a call continues an open deal, refuses a closed or someone else's, or starts a new one", async () => {
    const deal = (status: string, buyer = "b1") => ({ id: "d1", seller_id: "s", buyer_id: buyer, status, title: "t" });
    const calls: string[] = [];
    const db = (existing: unknown) => ({
      deal: async () => existing,
      updateDeal: async (_id: string, patch: object) => (calls.push(JSON.stringify(patch)), { ...(existing as object), ...patch }),
      createDeal: async (row: object) => ({ id: "new", status: "drafting", ...row }),
    }) as unknown as Db;
    const input = { sellerId: "s", buyerId: "b1", buyerName: "Ram" };
    expect((await dealForCall(db(null), input)).id).toBe("new");
    expect((await dealForCall(db(deal("summary_sent")), { ...input, dealId: "d1" })).status).toBe("drafting");
    expect(calls).toEqual(['{"status":"drafting"}']);
    expect((await dealForCall(db(deal("drafting")), { ...input, dealId: "d1" })).id).toBe("d1");
    await expect(dealForCall(db(deal("order_confirmed")), { ...input, dealId: "d1" })).rejects.toMatchObject({ code: "DEAL_CLOSED" });
    await expect(dealForCall(db(deal("drafting", "other")), { ...input, dealId: "d1" })).rejects.toMatchObject({ code: "DEAL_NOT_FOUND" });
    await expect(dealForCall(db(null), { ...input, dealId: "gone" })).rejects.toMatchObject({ code: "DEAL_NOT_FOUND" });
  });
});
