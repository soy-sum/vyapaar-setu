import { readJson, withDb } from "@/lib/finale/api";
import { readProduct, type ProductFields } from "@/lib/finale/products";

export const dynamic = "force-dynamic";

export const GET = (request: Request) => withDb(request, (db) => db.products());

export async function POST(request: Request) {
  const body = await readJson(request);
  return withDb(request, (db) => db.addProduct(readProduct(body, false) as ProductFields));
}
