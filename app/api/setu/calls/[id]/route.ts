import { withDb } from "@/lib/finale/api";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/**
 * One call for the seller's app: its row, turns after ?after=seq (for the live view), and
 * short-lived links to the quotation PDFs. Seller-only notes are included and marked: this
 * is the seller's own app.
 */
export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  const after = Number(new URL(request.url).searchParams.get("after")) || 0;
  return withDb(request, async (db) => {
    const call = await db.call(id);
    const [turns, buyer] = await Promise.all([db.turns(id, after), db.buyer(call.buyer_id).catch(() => null)]);
    const quotation = call.quotation as { files?: Record<string, string> } | null;
    const links: Record<string, string> = {};
    for (const [leg, path] of Object.entries(quotation?.files ?? {})) {
      links[leg] = await db.signedUrl(path, 3600).catch(() => "");
    }
    return { call: { ...call, buyer: buyer ? { id: buyer.id, name: buyer.name, language: buyer.language } : null }, turns, links };
  });
}
