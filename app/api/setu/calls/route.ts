import { callServer, guard, invalid, notSet, readJson, withDb } from "@/lib/finale/api";
import { errorResponse } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** Past calls, newest first, with their deal; ?buyerId= for one buyer. */
export async function GET(request: Request) {
  const buyerId = new URL(request.url).searchParams.get("buyerId") ?? undefined;
  return withDb(request, async (db) => {
    const [calls, buyers, deals] = await Promise.all([db.calls(undefined, buyerId), db.buyers(), db.deals(undefined, buyerId)]);
    const names = new Map(buyers.map((b) => [b.id, b.name]));
    const byId = new Map(deals.map((d) => [d.id, d]));
    return calls.map(({ id, deal_id, buyer_id, path, status, end_reason, started_at, ended_at }) => {
      const deal = byId.get(deal_id);
      return {
        id, deal_id, buyer_id, buyer: names.get(buyer_id) ?? "?", path, status, end_reason, started_at, ended_at,
        deal: deal ? { title: deal.title, status: deal.status } : null,
        total: (deal?.terms as { totals?: { total?: number } } | null)?.totals?.total ?? null,
      };
    });
  });
}

/**
 * "Start deal call": the call server rings the seller, then this buyer. With mode "app", the
 * seller talks in this browser instead: only the buyer is phoned, and the answer carries a
 * single-use link for her browser to join the call.
 */
export async function POST(request: Request) {
  const refused = guard(request);
  if (refused) return refused;
  const server = callServer();
  if (!server) return notSet(["CALL_SERVER_URL", "WEBHOOK_SECRET"]);
  const body = await readJson(request);
  if (typeof body.buyerId !== "string" || !body.buyerId) return invalid("Choose a buyer.");
  const mode = body.mode === "app" ? "app" : "phone";
  // Continue an open deal, or (no dealId) start a new one.
  const dealId = typeof body.dealId === "string" && body.dealId ? body.dealId : undefined;
  let response: Response;
  try {
    response = await fetch(`${server.url}/calls/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-webhook-secret": server.secret },
      body: JSON.stringify({ buyerId: body.buyerId, mode, ...(dealId ? { dealId } : {}) }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return errorResponse(502, "CALL_SERVER_DOWN", "The call server did not answer. Is it running?");
  }
  const answer = (await response.json().catch(() => ({}))) as { callId?: string; join?: string | null; error?: string; missing?: string[] };
  if (!response.ok) {
    const messages: Record<string, string> = {
      SELLER_PHONE_NOT_SET: "Add your own phone number in your profile first.",
      BUYER_NOT_FOUND: "That buyer was not found.",
      KEY_NOT_SET: `The call server is missing: ${(answer.missing ?? []).join(", ")}.`,
      DEAL_CLOSED: "That deal's order is already confirmed. Start a new deal instead.",
      DEAL_NOT_FOUND: "That deal was not found.",
      DIAL_REJECTED: "Exotel refused the call. On a trial account, both numbers must be verified.",
    };
    return errorResponse(response.status, answer.error ?? "CALL_FAILED", messages[answer.error ?? ""] ?? "The call could not be started.");
  }
  // Without the database, the call server has nothing to save to; the app needs its row.
  if (!answer.callId) return withDb(request, async () => { throw invalid("The call server has no database settings."); });
  return Response.json({ callId: answer.callId, join: mode === "app" ? (answer.join ?? null) : null }, { headers: { "Cache-Control": "no-store" } });
}
