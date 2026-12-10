import { notSet, readJson } from "@/lib/finale/api";
import { AuthError, Db, dbConfig, DB_KEYS } from "@/lib/finale/db";
import { e164, samePhone } from "@/lib/finale/session";
import { errorResponse } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/**
 * Sign-in step 2 (SPEC 14.8): send a code to the seller's phone through Supabase Auth. Only the
 * seller's own number may sign in. For the finale, Supabase's test phone numbers with a fixed code
 * are used: real SMS in India needs DLT-registered templates.
 */
export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return errorResponse(403, "FORBIDDEN");
  const config = dbConfig();
  if (!config) return notSet(DB_KEYS);
  const body = await readJson(request);
  const phone = typeof body.phone === "string" ? e164(body.phone) : null;
  if (!phone) return errorResponse(400, "BAD_REQUEST", "Phone: 10 digits, or + and country code.");
  const db = new Db(config);
  try {
    const seller = await db.seller();
    if (!samePhone(seller.phone, phone)) return errorResponse(404, "NOT_A_SELLER", "This number is not a Setu seller. Use the number in your profile.");
    await db.sendOtp(phone);
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof AuthError) {
      console.error("Supabase sign-in refused:", error.status, error.reason);
      if (/provider|disabled|sms/i.test(error.reason)) return errorResponse(503, "PHONE_SIGNIN_OFF", "Phone sign-in is not turned on in Supabase yet. Use the passcode for now.");
      if (error.status === 429) return errorResponse(429, "TOO_MANY", "Too many codes asked for. Wait a minute and try again.");
      return errorResponse(502, "OTP_FAILED", "The code could not be sent. Please try again.");
    }
    return errorResponse(502, "OTP_FAILED", "Supabase did not answer. Please try again.");
  }
}
