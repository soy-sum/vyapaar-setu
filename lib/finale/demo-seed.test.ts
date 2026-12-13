import { describe, expect, it } from "vitest";
import type { Buyer, Db } from "./db";
import { resetDemo, ResetError } from "./demo-seed";

class FakeDb {
  log: string[] = [];
  seller: Record<string, unknown> = {};
  products: Record<string, unknown>[] = [];
  deals: Record<string, unknown>[] = [{ id: "old" }];
  buyerPatch: Record<string, unknown> = {};
  constructor(private readonly list: Partial<Buyer>[]) {}
  async buyers() { return this.list as Buyer[]; }
  async updateSeller(patch: Record<string, unknown>) { this.seller = patch; this.log.push("seller"); return patch; }
  async deleteProducts() { this.products = []; this.log.push("delete products"); }
  async addProduct(row: Record<string, unknown>) { this.products.push(row); return row; }
  async updateBuyer(_id: string, patch: Record<string, unknown>) { this.buyerPatch = patch; return patch; }
  async deleteDeals() { this.deals = []; this.log.push("delete deals"); }
  async seedDeal(row: Record<string, unknown>) { this.deals.push(row); return row; }
}

describe("Reset demo", () => {
  it("restores profile, products and the demo buyer; replaces all deals with two past ones; keeps phones", async () => {
    const db = new FakeDb([{ id: "b1", name: "Ram", phone: "9800000002" }]);
    const result = await resetDemo(db as unknown as Db, new Date("2026-12-13T08:00:00Z"));
    expect(result).toEqual({ products: 3, deals: 2, buyer: "Ram" });
    expect(db.seller).toMatchObject({ gstin: "03ABCDE1234F1Z5", state: "Punjab", bill_type: "tax_invoice" });
    expect(db.seller).not.toHaveProperty("phone");
    expect(db.products.every((p) => p.hsn_code === "8311")).toBe(true);
    expect(db.buyerPatch).toMatchObject({ city: "Kolkata", state: "West Bengal" });
    expect(db.buyerPatch).not.toHaveProperty("phone");
    expect(db.deals.map((d) => [d.status, d.due_date])).toEqual([["paid", "2026-12-03"], ["bill_sent", "2026-12-08"]]);
  });

  it("without a demo buyer nothing is touched", async () => {
    const db = new FakeDb([{ id: "b2", name: "Someone" }]);
    await expect(resetDemo(db as unknown as Db)).rejects.toBeInstanceOf(ResetError);
    expect(db.log).toEqual([]);
  });
});
