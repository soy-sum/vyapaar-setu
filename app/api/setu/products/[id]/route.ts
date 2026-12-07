import { readJson, withDb } from "@/lib/finale/api";
import { readProduct } from "@/lib/finale/products";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  const body = await readJson(request);
  return withDb(request, (db) => db.updateProduct(id, readProduct(body, true)));
}

export async function DELETE(request: Request, { params }: Context) {
  const { id } = await params;
  return withDb(request, async (db) => {
    await db.deleteProduct(id);
    return { ok: true };
  });
}
