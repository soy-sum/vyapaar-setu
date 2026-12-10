import { invalid, readJson, withDb } from "@/lib/finale/api";
import { readPlace } from "@/lib/finale/place";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** Edits a buyer's city and state (the default delivery place, and IGST or CGST + SGST). */
export async function PATCH(request: Request, { params }: Context) {
  const { id } = await params;
  const body = await readJson(request);
  return withDb(request, async (db) => {
    const patch = readPlace(body);
    if (Object.keys(patch).length === 0) throw invalid("Nothing to change.");
    const buyer = await db.buyer(id);
    // One seller for the demo; a buyer of another seller is not found.
    if (buyer.seller_id !== (await db.seller()).id) throw invalid("Buyer not found.");
    return db.updateBuyer(id, patch);
  });
}
