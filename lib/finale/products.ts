// The catalogue form, checked on the server.

import { invalid } from "./api";
import { engineItemFor, toPaise, type Product } from "./db";

export type ProductFields = Omit<Product, "id" | "seller_id" | "created_at">;

/** Checks a product form; partial for an edit. Prices arrive in rupees and are kept in paise. */
export function readProduct(body: Record<string, unknown>, partial: boolean): Partial<ProductFields> {
  const out: Partial<ProductFields> = {};
  const has = (key: string) => body[key] !== undefined && body[key] !== "";
  if (!partial || has("name") || has("size_grade")) {
    const name = String(body.name ?? "").trim().toUpperCase();
    const size = String(Number(body.size_grade ?? ""));
    if (!engineItemFor({ name, size_grade: size })) throw invalid("Setu understands E6013 2.5 mm, E6013 3.15 mm and E7018 3.15 mm for now.");
    out.name = name;
    out.size_grade = size;
  }
  if (!partial || has("unit")) {
    if (body.unit !== "box" && body.unit !== "kg") throw invalid("Unit: box or kg.");
    out.unit = body.unit;
  }
  if (!partial || has("floor_price")) {
    const floor = Number(body.floor_price);
    if (!Number.isFinite(floor) || floor <= 0) throw invalid("Enter your lowest price.");
    out.floor_price_paise = toPaise(floor);
  }
  if (has("list_price")) {
    const list = Number(body.list_price);
    if (!Number.isFinite(list) || list <= 0) throw invalid("List price must be a positive number.");
    out.list_price_paise = toPaise(list);
  } else if (!partial) out.list_price_paise = null;
  if (has("box_weight_kg")) {
    const kg = Number(body.box_weight_kg);
    if (!Number.isFinite(kg) || kg <= 0) throw invalid("Box weight must be a positive number.");
    out.box_weight_kg = kg;
  } else if (!partial) out.box_weight_kg = null;
  return out;
}

