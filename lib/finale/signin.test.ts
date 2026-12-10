import { afterEach, describe, expect, it, vi } from "vitest";
import { guard } from "./api";
import { readProduct } from "./products";
import { GSTIN, readBusiness } from "./profile";
import { e164, makeSession, readSession, samePhone, SESSION_COOKIE, sessionCookie } from "./session";

afterEach(() => vi.unstubAllEnvs());

describe("sign-in session", () => {
  it("is signed; a changed or expired cookie is refused; no Supabase key means no sign-in", () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
    const value = makeSession("seller-1", 1_000)!;
    expect(readSession(`a=b; ${SESSION_COOKIE}=${value}`, 2_000)).toMatchObject({ sellerId: "seller-1" });
    const [payload, signature] = value.split(".");
    const forged = Buffer.from(JSON.stringify({ sellerId: "someone-else", exp: 9e15 })).toString("base64url");
    expect(readSession(`${SESSION_COOKIE}=${forged}.${signature}`)).toBeNull();
    expect(readSession(`${SESSION_COOKIE}=${payload}.x${signature.slice(1)}`, 2_000)).toBeNull();
    expect(readSession(`${SESSION_COOKIE}=${value}`, 1_000 + 31 * 86_400_000)).toBeNull();
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "another-key");
    expect(readSession(`${SESSION_COOKIE}=${value}`, 2_000)).toBeNull();
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    expect(makeSession("seller-1")).toBeNull();
    expect(sessionCookie("v", true)).toMatch(/HttpOnly; SameSite=Lax; Max-Age=2592000; Secure$/);
  });

  it("the passcode guard lets a signed-in seller through", () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key");
    vi.stubEnv("SETU_PASSCODE", "open-sesame");
    const plain = new Request("http://x/api/setu/home");
    expect(guard(plain)?.status).toBe(401);
    expect(guard(new Request("http://x/api/setu/home", { headers: { "x-setu-passcode": "open-sesame" } }))).toBeNull();
    expect(guard(new Request("http://x/api/setu/home", { headers: { cookie: `${SESSION_COOKIE}=${makeSession("s")}` } }))).toBeNull();
    expect(guard(new Request("http://x/api/setu/home", { headers: { cookie: `${SESSION_COOKIE}=${makeSession("s")}`, "sec-fetch-site": "cross-site" } }))?.status).toBe(403);
  });

  it("phones in E.164 for Supabase; the same number written two ways matches", () => {
    expect(e164("98765 43210")).toBe("+919876543210");
    expect(e164("+91 98765-43210")).toBe("+919876543210");
    expect(e164("12345")).toBeNull();
    expect(samePhone("9876543210", "+919876543210")).toBe(true);
    expect(samePhone("9876543210", "9876543211")).toBe(false);
    expect(samePhone(null, "9876543210")).toBe(false);
  });
});

describe("profile and product fields for bills", () => {
  it("GSTIN must look like one; bill type, GST rate, freight and validity are checked", () => {
    expect(GSTIN.test("03ABCDE1234F1Z5")).toBe(true);
    expect(readBusiness({ gstin: " 03abcde1234f1z5 ", business_name: " Rathore Electrodes ", bill_type: "tax_invoice", default_gst_rate: "18", default_freight_payer: "seller", default_validity_days: "10" }))
      .toEqual({ gstin: "03ABCDE1234F1Z5", business_name: "Rathore Electrodes", bill_type: "tax_invoice", default_gst_rate: 18, default_freight_payer: "seller", default_validity_days: 10 });
    expect(readBusiness({ gstin: "", certifications: "" })).toEqual({ gstin: null, certifications: null });
    for (const bad of [{ gstin: "03ABCDE1234" }, { bill_type: "invoice" }, { default_gst_rate: 17 }, { default_freight_payer: "nobody" }, { default_validity_days: 0 }]) {
      expect(() => readBusiness(bad)).toThrow();
    }
  });

  it("HSN code is 4, 6 or 8 digits; GST rate one of the slabs or your default", () => {
    expect(readProduct({ hsn_code: "8311 10 00", gst_rate: "12" }, true)).toEqual({ hsn_code: "83111000", gst_rate: 12 });
    expect(readProduct({ hsn_code: "", gst_rate: "" }, true)).toEqual({ hsn_code: null, gst_rate: null });
    expect(() => readProduct({ hsn_code: "831" }, true)).toThrow();
    expect(() => readProduct({ gst_rate: "15" }, true)).toThrow();
  });
});
