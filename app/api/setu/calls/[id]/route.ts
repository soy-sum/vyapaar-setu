import { withDb } from "@/lib/finale/api";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/**
 * One call for the seller's app: the call, its deal, turns after ?after=seq (for the live view),
 * and short-lived links to the quotation PDFs. Seller-only notes are included and marked: this
 * is the seller's own app. The shape stays as before M6.1 (final_terms, quotation on the call),
 * now read from the deal and its documents.
 */
export async function GET(request: Request, { params }: Context) {
  const { id } = await params;
  const after = Number(new URL(request.url).searchParams.get("after")) || 0;
  return withDb(request, async (db) => {
    const call = await db.call(id);
    const [turns, buyer, deal, documents, traces] = await Promise.all([
      db.turns(id, after),
      db.buyer(call.buyer_id).catch(() => null),
      db.deal(call.deal_id),
      db.documents(call.deal_id),
      // "Behind the call": all traces each time (they gain timings after the turn is saved). Seller's app only.
      db.traces(id).catch(() => []),
    ]);
    const copies = documents.filter((d) => d.kind === "quotation");
    const links: Record<string, string> = {};
    for (const copy of copies) {
      if (copy.recipient && copy.pdf_path) links[copy.recipient] = await db.signedUrl(copy.pdf_path, 3600).catch(() => "");
    }
    const sent = (leg: "seller" | "buyer") => {
      const copy = copies.findLast((d) => d.recipient === leg);
      return copy?.sent_at ? { ok: true } : { ok: false, error: "NOT_SENT" };
    };
    const totals = (deal.terms as { totals?: { total?: number } } | null)?.totals;
    return {
      call: {
        ...call,
        final_terms: deal.terms,
        quotation: copies.length ? { number: copies[0].text, total: totals?.total ?? null, whatsapp: { seller: sent("seller"), buyer: sent("buyer") } } : null,
        deal: { id: deal.id, title: deal.title, status: deal.status },
        buyer: buyer ? { id: buyer.id, name: buyer.name, language: buyer.language, city: buyer.city ?? null } : null,
      },
      turns: turns.map(({ trace: _trace, ...turn }) => turn),
      traces: traces.map((t) => t.trace),
      links,
    };
  });
}
