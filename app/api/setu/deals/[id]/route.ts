import { readJson, withDb, invalid } from "@/lib/finale/api";
import { BillError, billGaps, buildBill } from "@/lib/finale/bill";
import { nextDealStatus } from "@/lib/finale/deal-status";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/**
 * One deal for the seller: its status, terms, documents (with short-lived PDF links), and the
 * draft bill with what it still lacks. The seller's own app: never shown to the buyer.
 */
export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  return withDb(request, async (db) => {
    const deal = await db.deal(id);
    const [buyer, seller, products, documents, calls] = await Promise.all([
      db.buyer(deal.buyer_id), db.seller(deal.seller_id), db.products(deal.seller_id), db.documents(deal.id), db.calls(deal.seller_id, deal.buyer_id),
    ]);
    const links: Record<string, string> = {};
    for (const doc of documents) if (doc.pdf_path) links[doc.id] = await db.signedUrl(doc.pdf_path, 3600).catch(() => "");
    let draft = null;
    let draftError: string | null = null;
    try {
      const bill = buildBill({ deal, seller, buyer, products, version: documents.filter((d) => (d.kind === "proforma" || d.kind === "estimate") && d.recipient === "buyer").length + 1 });
      draft = { bill, gaps: billGaps(bill) };
    } catch (error) {
      draftError = error instanceof BillError ? error.code : "FAILED";
    }
    return {
      deal,
      buyer: { id: buyer.id, name: buyer.name, city: buyer.city ?? null, language: buyer.language, phone: buyer.phone },
      seller: { name: seller.name, billType: seller.bill_type ?? "estimate" },
      documents,
      links,
      calls: calls.filter((c) => c.deal_id === deal.id).map(({ id: callId, status, end_reason, started_at }) => ({ id: callId, status, end_reason, started_at })),
      draft,
      draftError,
    };
  });
}

/**
 * { action: "mark_confirmed" }: the buyer confirmed another way (a call, a message).
 * { action: "mark_paid" }: the money came in. Only by the status rules.
 */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  const body = await readJson(request);
  return withDb(request, async (db) => {
    const deal = await db.deal(id);
    const event = body.action === "mark_confirmed" ? "seller_marked_confirmed" : body.action === "mark_paid" ? "marked_paid" : null;
    if (!event) throw invalid("Unknown action.");
    const next = nextDealStatus(deal.status, event);
    if (!next) throw invalid(event === "marked_paid" ? "Only a confirmed or billed deal can be marked paid." : "This deal cannot be marked confirmed now.");
    return db.updateDeal(deal.id, { status: next, ...(event === "marked_paid" ? { paid_at: new Date().toISOString() } : {}) });
  });
}
