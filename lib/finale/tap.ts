// The seller's taps on her live card (SPEC-phone-calls 14.6): passed to the call server that
// runs the call. Server only.

import { errorResponse } from "@/lib/server/http";
import { callServer, notSet } from "./api";
import type { Db } from "./db";

export type Tap = { kind: "confirm"; version?: number } | { kind: "skip"; term: string } | { kind: "pick"; lineId: string; product?: string; sizeMm?: number; keep?: boolean };

const REFUSED: Record<string, string> = {
  NOT_READING_BACK: "Setu has not read the terms back yet.",
  ALREADY_CONFIRMED: "Your yes is already counted.",
  STALE_VERSION: "The terms changed since you tapped. Check the new read-back and tap again.",
  NOT_MISSING: "That term is not waiting to be agreed.",
  NOT_UNMATCHED: "That line already has its product.",
  CALL_ENDED: "The call has ended.",
  UNKNOWN_CALL: "This call is not running any more.",
};

/** Sends one tap for a call row; answers in plain words. */
export async function sendTap(db: Db, callId: string, tap: Tap): Promise<Response> {
  const server = callServer();
  if (!server) return notSet(["CALL_SERVER_URL", "WEBHOOK_SECRET"]);
  const call = await db.call(callId);
  if (!call.session_id || call.ended_at) return errorResponse(409, "CALL_ENDED", REFUSED.CALL_ENDED);
  let response: Response;
  try {
    response = await fetch(`${server.url}/calls/${encodeURIComponent(call.session_id)}/${tap.kind}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-webhook-secret": server.secret },
      body: JSON.stringify(
        tap.kind === "skip" ? { term: tap.term }
          : tap.kind === "pick" ? { lineId: tap.lineId, ...(tap.keep ? { keep: true } : { product: tap.product, sizeMm: tap.sizeMm }) }
            : tap.version !== undefined ? { version: tap.version } : {},
      ),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    return errorResponse(502, "CALL_SERVER_DOWN", "The call server did not answer. Try again, or say it on the call.");
  }
  if (response.ok) return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  const { error } = (await response.json().catch(() => ({}))) as { error?: string };
  return errorResponse(response.status === 404 ? 409 : response.status, error ?? "TAP_FAILED", REFUSED[error ?? ""] ?? "That did not go through. Say it on the call instead.");
}
