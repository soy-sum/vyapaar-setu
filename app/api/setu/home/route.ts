import { withDb } from "@/lib/finale/api";
import { todayInIndia } from "@/lib/finale/bill";
import { buildHome, firstBillGaps } from "@/lib/finale/home";

export const dynamic = "force-dynamic";

/** The seller's home (SPEC 14.8): To collect, To ping, this week's line, and first-bill readiness. */
export async function GET(request: Request) {
  return withDb(request, async (db) => {
    const [seller, deals, buyers, calls, products] = await Promise.all([db.seller(), db.deals(), db.buyers(), db.calls(), db.products()]);
    return {
      seller: { name: seller.name },
      home: buildHome({ deals, buyers, calls, today: todayInIndia() }),
      firstBill: firstBillGaps(seller, products),
      buyers: buyers.length,
    };
  });
}
