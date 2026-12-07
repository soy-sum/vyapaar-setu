import { afterEach, describe, expect, it, vi } from "vitest";
import { guard, PASSCODE_HEADER } from "./api";
import { engineItemFor, floorsFrom } from "./db";
import { readProduct } from "./products";

const request = (headers: Record<string, string> = {}) => new Request("http://localhost/api/setu/buyers", { headers });

describe("Setu API guard", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("refuses other websites", () => {
    expect(guard(request({ "sec-fetch-site": "cross-site" }))?.status).toBe(403);
    expect(guard(request({ "sec-fetch-site": "same-origin" }))).toBeNull();
  });

  it("asks for the passcode when one is set, and placeholders do not count", async () => {
    vi.stubEnv("SETU_PASSCODE", "your_setu_passcode");
    expect(guard(request())).toBeNull();
    vi.stubEnv("SETU_PASSCODE", "open-sesame");
    const refused = guard(request());
    expect(refused?.status).toBe(401);
    expect(await refused!.json()).toMatchObject({ error: "PASSCODE_REQUIRED" });
    expect(guard(request({ [PASSCODE_HEADER]: "wrong" }))?.status).toBe(401);
    expect(guard(request({ [PASSCODE_HEADER]: "open-sesame" }))).toBeNull();
  });
});

describe("catalogue form", () => {
  it("accepts only products the deal engine understands, and keeps money in paise", () => {
    expect(readProduct({ name: "e6013", size_grade: "2.50", unit: "box", floor_price: "1420", list_price: "1500.5", box_weight_kg: "20" }, false)).toEqual({
      name: "E6013", size_grade: "2.5", unit: "box", floor_price_paise: 142000, list_price_paise: 150050, box_weight_kg: 20,
    });
    expect(() => readProduct({ name: "E9999", size_grade: "2.5", unit: "box", floor_price: "1" }, false)).toThrow();
    expect(() => readProduct({ name: "E6013", size_grade: "2.5", unit: "box", floor_price: "-5" }, false)).toThrow();
    expect(readProduct({ floor_price: "1450" }, true)).toEqual({ floor_price_paise: 145000 });
    expect(engineItemFor({ name: "E7018", size_grade: "3.15" })?.id).toBe("E7018-3.15");
  });

  it("gives the engine the seller's own floors", () => {
    const row = { id: "", seller_id: "", created_at: "", box_weight_kg: null, list_price_paise: null };
    expect(floorsFrom([{ ...row, name: "E6013", size_grade: "2.5", unit: "box", floor_price_paise: 143000 }])).toEqual({ "E6013-2.5": { per_box: 1430 } });
  });
});
