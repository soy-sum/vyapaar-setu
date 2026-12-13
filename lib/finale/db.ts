// Server-only access to the phone-call data in Supabase (supabase/migrations). Used by the
// web app's API routes and by the call server. It talks to Supabase's REST API with the
// service-role key, which never leaves the server; RLS blocks the public key entirely.

import { CATALOGUE } from "@/lib/catalogue";
import type { Floors, GstRates } from "@/lib/deal/types";
import { isLanguageCode, type LanguageCode } from "@/lib/languages";
import type { DealStatus } from "./deal-status";

/** The one seller of the demo (seed.sql). Kept as a column everywhere so login can come later. */
export const DEMO_SELLER_ID = "00000000-0000-4000-8000-000000000001";

export interface Seller {
  id: string;
  name: string;
  phone: string | null;
  language: LanguageCode;
  /** M6.1–M6.2: for bills and the call's defaults (SPEC 14.2, 14.5). */
  business_name?: string | null;
  city?: string | null;
  state?: string | null;
  gstin?: string | null;
  certifications?: string | null;
  bill_type?: "tax_invoice" | "estimate";
  default_gst_rate?: number;
  default_payment_terms?: string | null;
  default_freight_payer?: "buyer" | "seller";
  default_validity_days?: number;
  created_at: string;
}
export interface Buyer {
  id: string;
  seller_id: string;
  name: string;
  phone: string;
  language: LanguageCode;
  language_confirmed: boolean;
  company?: string | null;
  city?: string | null;
  state?: string | null;
  created_at: string;
}
export interface Product {
  id: string;
  seller_id: string;
  name: string;
  size_grade: string;
  unit: "box" | "kg";
  box_weight_kg: number | null;
  floor_price_paise: number;
  list_price_paise: number | null;
  hsn_code?: string | null;
  /** Percent; null uses the seller's default_gst_rate. */
  gst_rate?: number | null;
  created_at: string;
}
/** One negotiation with a buyer (SPEC 14.2). It may take several calls. */
export interface DealRow {
  id: string;
  seller_id: string;
  buyer_id: string;
  title: string;
  status: DealStatus;
  /** The terms as the deal engine left them (final terms, totals); never floor prices. */
  terms: unknown;
  still_to_agree: unknown;
  credit_days: number | null;
  bill_date: string | null;
  due_date: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}
/** One phone (or app) call on a deal. Was deal_calls, which stays in the database untouched. */
export interface CallRow {
  id: string;
  deal_id: string;
  seller_id: string;
  buyer_id: string;
  path: "phone" | "app" | null;
  session_id: string | null;
  status: string;
  end_reason: string | null;
  started_at: string;
  ended_at: string | null;
  /** M6.3: the live quotation card while the call runs (seller only: it has her floors). */
  live?: unknown;
}
/** A summary or bill sent for a deal, per language. 'quotation' is the M5 PDF, until M6.4 replaces it. */
export interface DocumentRow {
  id: string;
  deal_id: string;
  kind: "summary" | "proforma" | "estimate" | "quotation";
  version: number;
  recipient: "seller" | "buyer" | null;
  lang: string | null;
  text: string | null;
  pdf_path: string | null;
  sent_at: string | null;
  wa_message_id: string | null;
  buyer_reply: "confirm" | "change" | null;
  replied_at: string | null;
  created_at: string;
}
export interface TurnRow {
  id: number;
  call_id: string;
  seq: number;
  speaker: "seller" | "buyer" | "agent1" | "agent2";
  visibility: "shared" | "seller_only";
  lang: string | null;
  original_text: string | null;
  translated_text: string | null;
  terms: unknown;
  /** "Behind the call" (13 Dec): this turn's trace, seller only. */
  trace?: unknown;
  created_at: string;
}

export interface DbConfig { url: string; key: string }

/** Supabase Auth refused (e.g. phone sign-in not enabled, wrong code). `reason` is Supabase's short text, never a key. */
export class AuthError extends Error {
  constructor(readonly status: number, readonly reason: string) {
    super(`AUTH_${status}`);
  }
}

export class DbError extends Error {
  constructor(readonly code: "DB_NOT_SET" | "DB_REJECTED" | "DB_FAILED" | "NOT_FOUND", readonly status?: number) {
    super(code);
  }
}

const value = (env: Record<string, string | undefined>, name: string) => {
  const v = env[name]?.trim();
  return v && !v.startsWith("your_") ? v : undefined;
};

/** null when Supabase is not configured: callers show "not set" instead of failing. */
export function dbConfig(env: Record<string, string | undefined> = process.env): DbConfig | null {
  const url = value(env, "SUPABASE_URL");
  const key = value(env, "SUPABASE_SERVICE_ROLE_KEY");
  return url && key ? { url: url.replace(/\/+$/, ""), key } : null;
}

export const DB_KEYS = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;

type Fetch = typeof fetch;

export class Db {
  constructor(private readonly config: DbConfig, private readonly fetchImpl: Fetch = fetch) {}

  /**
   * The legacy service_role key is a JWT and also goes in Authorization. The newer secret
   * keys (sb_secret_…) go only in the apikey header: Supabase refuses them as a Bearer token.
   */
  private auth(): Record<string, string> {
    return this.config.key.startsWith("eyJ") ? { apikey: this.config.key, Authorization: `Bearer ${this.config.key}` } : { apikey: this.config.key };
  }

  private async request<T>(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.config.url}/rest/v1/${path}`, {
        method: init.method ?? "GET",
        headers: {
          ...this.auth(),
          "Content-Type": "application/json",
          ...(init.prefer ? { Prefer: init.prefer } : {}),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new DbError("DB_FAILED");
    }
    if (response.status === 401 || response.status === 403) throw new DbError("DB_REJECTED", response.status);
    if (!response.ok) throw new DbError("DB_FAILED", response.status);
    const text = await response.text();
    return (text ? JSON.parse(text) : null) as T;
  }

  private async one<T>(path: string): Promise<T> {
    const rows = await this.request<T[]>(path);
    if (!rows?.[0]) throw new DbError("NOT_FOUND", 404);
    return rows[0];
  }

  private insert<T>(table: string, row: object): Promise<T> {
    return this.request<T[]>(table, { method: "POST", body: row, prefer: "return=representation" }).then((rows) => rows[0]);
  }

  private update<T>(table: string, id: string, patch: object): Promise<T> {
    return this.request<T[]>(`${table}?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", body: patch, prefer: "return=representation" }).then((rows) => {
      if (!rows?.[0]) throw new DbError("NOT_FOUND", 404);
      return rows[0];
    });
  }

  // ---- Seller, buyers, products ----

  seller(id = DEMO_SELLER_ID) {
    return this.one<Seller>(`sellers?id=eq.${encodeURIComponent(id)}&select=*`);
  }
  updateSeller(patch: Partial<Omit<Seller, "id" | "created_at">>, id = DEMO_SELLER_ID) {
    return this.update<Seller>("sellers", id, patch);
  }
  buyers(sellerId = DEMO_SELLER_ID) {
    return this.request<Buyer[]>(`buyers?seller_id=eq.${encodeURIComponent(sellerId)}&select=*&order=created_at.desc`);
  }
  buyer(id: string) {
    return this.one<Buyer>(`buyers?id=eq.${encodeURIComponent(id)}&select=*`);
  }
  addBuyer(row: Pick<Buyer, "name" | "phone" | "language"> & Partial<Pick<Buyer, "city" | "state">>, sellerId = DEMO_SELLER_ID) {
    return this.insert<Buyer>("buyers", { ...row, seller_id: sellerId });
  }
  updateBuyer(id: string, patch: Partial<Pick<Buyer, "name" | "phone" | "language" | "language_confirmed" | "city" | "state" | "company">>) {
    return this.update<Buyer>("buyers", id, patch);
  }
  products(sellerId = DEMO_SELLER_ID) {
    return this.request<Product[]>(`products?seller_id=eq.${encodeURIComponent(sellerId)}&select=*&order=name.asc,size_grade.asc`);
  }
  addProduct(row: Omit<Product, "id" | "seller_id" | "created_at">, sellerId = DEMO_SELLER_ID) {
    return this.insert<Product>("products", { ...row, seller_id: sellerId });
  }
  updateProduct(id: string, patch: Partial<Omit<Product, "id" | "seller_id" | "created_at">>) {
    return this.update<Product>("products", id, patch);
  }
  deleteProduct(id: string) {
    return this.request<null>(`products?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  // ---- Deals ----

  createDeal(row: Pick<DealRow, "seller_id" | "buyer_id" | "title"> & Partial<Pick<DealRow, "status">>) {
    return this.insert<DealRow>("deals", row);
  }
  updateDeal(id: string, patch: Partial<Omit<DealRow, "id" | "created_at" | "updated_at">>) {
    return this.update<DealRow>("deals", id, patch);
  }
  deal(id: string) {
    return this.one<DealRow>(`deals?id=eq.${encodeURIComponent(id)}&select=*`);
  }
  deals(sellerId = DEMO_SELLER_ID, buyerId?: string) {
    const buyer = buyerId ? `&buyer_id=eq.${encodeURIComponent(buyerId)}` : "";
    return this.request<DealRow[]>(`deals?seller_id=eq.${encodeURIComponent(sellerId)}${buyer}&select=*&order=updated_at.desc&limit=100`);
  }

  // ---- Reset demo (13 Dec): seller-wide clean-up and seeded rows ----

  /** Deletes every deal of the seller; their calls, turns and documents go with them (cascade). */
  deleteDeals(sellerId = DEMO_SELLER_ID) {
    return this.request<null>(`deals?seller_id=eq.${encodeURIComponent(sellerId)}`, { method: "DELETE" });
  }
  deleteProducts(sellerId = DEMO_SELLER_ID) {
    return this.request<null>(`products?seller_id=eq.${encodeURIComponent(sellerId)}`, { method: "DELETE" });
  }
  /** A deal with its past already filled in (status, terms, bill and due dates). */
  seedDeal(row: Omit<DealRow, "id" | "created_at" | "updated_at"> & { updated_at?: string; created_at?: string }) {
    return this.insert<DealRow>("deals", row);
  }

  // ---- Calls and turns ----

  createCall(row: Pick<CallRow, "deal_id" | "seller_id" | "buyer_id" | "path" | "session_id" | "status">) {
    return this.insert<CallRow>("calls", row);
  }
  updateCall(id: string, patch: Partial<Omit<CallRow, "id" | "deal_id">>) {
    return this.update<CallRow>("calls", id, patch);
  }
  calls(sellerId = DEMO_SELLER_ID, buyerId?: string) {
    const buyer = buyerId ? `&buyer_id=eq.${encodeURIComponent(buyerId)}` : "";
    return this.request<CallRow[]>(`calls?seller_id=eq.${encodeURIComponent(sellerId)}${buyer}&select=*&order=started_at.desc&limit=50`);
  }
  call(id: string) {
    return this.one<CallRow>(`calls?id=eq.${encodeURIComponent(id)}&select=*`);
  }

  // ---- Documents ----

  addDocument(row: Omit<DocumentRow, "id" | "created_at" | "buyer_reply" | "replied_at"> & Partial<Pick<DocumentRow, "buyer_reply" | "replied_at">>) {
    return this.insert<DocumentRow>("documents", row);
  }
  documents(dealId: string) {
    return this.request<DocumentRow[]>(`documents?deal_id=eq.${encodeURIComponent(dealId)}&select=*&order=created_at.asc`);
  }
  document(id: string) {
    return this.one<DocumentRow>(`documents?id=eq.${encodeURIComponent(id)}&select=*`);
  }
  updateDocument(id: string, patch: Partial<Pick<DocumentRow, "sent_at" | "wa_message_id" | "buyer_reply" | "replied_at" | "pdf_path">>) {
    return this.update<DocumentRow>("documents", id, patch);
  }
  addTurn(row: Omit<TurnRow, "id" | "created_at">) {
    return this.request<null>("turns", { method: "POST", body: row, prefer: "return=minimal" });
  }
  /** Saves a turn's trace (written again as timings arrive). */
  updateTurnTrace(callId: string, seq: number, trace: unknown) {
    return this.request<null>(`turns?call_id=eq.${encodeURIComponent(callId)}&seq=eq.${seq}`, { method: "PATCH", body: { trace }, prefer: "return=minimal" });
  }
  /** Every turn's trace for a call (the panel reads them all; they change after the turn is saved). */
  traces(callId: string) {
    return this.request<{ seq: number; trace: unknown }[]>(`turns?call_id=eq.${encodeURIComponent(callId)}&trace=not.is.null&select=seq,trace&order=seq.asc`);
  }
  turns(callId: string, afterSeq = 0) {
    return this.request<TurnRow[]>(`turns?call_id=eq.${encodeURIComponent(callId)}&seq=gt.${afterSeq}&select=*&order=seq.asc`);
  }

  // ---- Inbound messages, each handled once (demo safety, 12 Dec) ----

  /** True the first time this provider message id is seen; false for a repeat. */
  async claimInbound(provider: "twilio" | "meta", messageId: string): Promise<boolean> {
    const rows = await this.request<unknown[]>("inbound_messages", {
      method: "POST",
      body: { provider, message_id: messageId },
      prefer: "resolution=ignore-duplicates,return=representation",
    });
    return Array.isArray(rows) && rows.length > 0;
  }

  // ---- Phone sign-in (Supabase Auth, SMS OTP; SPEC 14.8) ----

  /**
   * Asks Supabase to send a code to this phone (E.164). With Supabase's test phone numbers no SMS
   * is sent and the fixed code works. Throws AuthError with Supabase's short reason.
   */
  async sendOtp(phone: string): Promise<void> {
    await this.authCall("otp", { phone, create_user: true });
  }

  /** Checks the code; true when Supabase accepts it. */
  async verifyOtp(phone: string, token: string): Promise<boolean> {
    try {
      await this.authCall("verify", { type: "sms", phone, token });
      return true;
    } catch (error) {
      if (error instanceof AuthError && error.status < 500 && error.status !== 422) return false;
      if (error instanceof AuthError && /expired|invalid/i.test(error.reason)) return false;
      throw error;
    }
  }

  private async authCall(path: string, body: object): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.config.url}/auth/v1/${path}`, {
        method: "POST",
        headers: { ...this.auth(), "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new DbError("DB_FAILED");
    }
    const json = (await response.json().catch(() => ({}))) as { msg?: string; message?: string; error_description?: string; error_code?: string };
    if (!response.ok) throw new AuthError(response.status, json.error_code ?? json.msg ?? json.message ?? json.error_description ?? "");
    return json;
  }

  // ---- Storage (private bucket "quotations") ----

  async upload(path: string, bytes: Uint8Array, contentType: string): Promise<void> {
    const response = await this.fetchImpl(`${this.config.url}/storage/v1/object/quotations/${path}`, {
      method: "POST",
      headers: { ...this.auth(), "Content-Type": contentType, "x-upsert": "true" },
      body: new Blob([new Uint8Array(bytes)], { type: contentType }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!response?.ok) throw new DbError("DB_FAILED", response?.status);
  }

  /** A saved file's bytes (to send a bill again). */
  async download(path: string): Promise<Buffer> {
    const response = await this.fetchImpl(`${this.config.url}/storage/v1/object/quotations/${path}`, {
      headers: this.auth(),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!response?.ok) throw new DbError(response?.status === 404 ? "NOT_FOUND" : "DB_FAILED", response?.status);
    return Buffer.from(await response.arrayBuffer());
  }

  /** A link that works for a while without any key. */
  async signedUrl(path: string, seconds = 3600): Promise<string> {
    const response = await this.fetchImpl(`${this.config.url}/storage/v1/object/sign/quotations/${path}`, {
      method: "POST",
      headers: { ...this.auth(), "Content-Type": "application/json" },
      body: JSON.stringify({ expiresIn: seconds }),
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (!response?.ok) throw new DbError("DB_FAILED", response?.status);
    const { signedURL } = (await response.json()) as { signedURL: string };
    return `${this.config.url}/storage/v1${signedURL}`;
  }
}

// ---- Shared checks and conversions ----

export const PHONE = /^\+?\d{10,13}$/;
export const cleanPhone = (phone: string) => phone.replace(/[\s()-]/g, "");

export function readLanguage(value: unknown): LanguageCode | null {
  return isLanguageCode(value) ? value : null;
}

/** The products the deal engine understands: product and size must match its catalogue. */
export const ENGINE_PRODUCTS = CATALOGUE.map((item) => ({ id: item.id, name: item.grade, size: String(item.sizeMm), boxKg: item.boxKg }));

export function engineItemFor(product: Pick<Product, "name" | "size_grade">) {
  return CATALOGUE.find((item) => item.grade === product.name.trim().toUpperCase() && String(item.sizeMm) === String(Number(product.size_grade))) ?? null;
}

/** GST rate per product in percent, for the deal engine: the product's own, else the seller's default. */
export function gstRatesFrom(products: Product[], sellerDefault = 18): GstRates {
  const rates: GstRates = {};
  for (const product of products) {
    const item = engineItemFor(product);
    if (item) rates[item.id] = product.gst_rate ?? sellerDefault;
  }
  return rates;
}

/** The seller's floors from her catalogue, in the shape the deal engine takes. Seller only. */
export function floorsFrom(products: Product[]): Floors {
  const floors: Floors = {};
  for (const product of products) {
    const item = engineItemFor(product);
    if (!item) continue;
    const key = product.unit === "kg" ? "per_kg" : "per_box";
    floors[item.id] = { ...floors[item.id], [key]: product.floor_price_paise / 100 };
  }
  return floors;
}

export const toPaise = (rupees: number) => Math.round(rupees * 100);
