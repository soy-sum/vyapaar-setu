import { notSet, readJson } from "@/lib/finale/api";
import { AuthError, Db, dbConfig, DB_KEYS, readLanguage } from "@/lib/finale/db";
import { e164, makeSession, samePhone, sessionCookie } from "@/lib/finale/session";
import { errorResponse } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/**
 * Sign-in step 3: Supabase checks the code; then the app keeps a signed session cookie. The
 * language chosen on the first screen becomes the seller's call language.
 */
export async function POST(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return errorResponse(403, "FORBIDDEN");
  const config = dbConfig();
  if (!config) return notSet(DB_KEYS);
  const body = await readJson(request);
  const phone = typeof body.phone === "string" ? e164(body.phone) : null;
  const token = typeof body.code === "string" ? body.code.replace(/\D/g, "") : "";
  if (!phone || token.length < 4) return errorResponse(400, "BAD_REQUEST", "Enter the code from the message.");
  const db = new Db(config);
  try {
    const seller = await db.seller();
    if (!samePhone(seller.phone, phone)) return errorResponse(404, "NOT_A_SELLER", "This number is not a Setu seller.");
    if (!(await db.verifyOtp(phone, token))) return errorResponse(401, "WRONG_CODE", "That code did not match, or it expired. Ask for a new one.");
    const language = readLanguage(body.language);
    if (language && language !== seller.language) await db.updateSeller({ language });
    const session = makeSession(seller.id);
    if (!session) return notSet(DB_KEYS);
    const secure = new URL(request.url).protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
    return Response.json({ ok: true, name: seller.name }, { headers: { "Cache-Control": "no-store", "Set-Cookie": sessionCookie(session, secure) } });
  } catch (error) {
    if (error instanceof AuthError) console.error("Supabase verify refused:", error.status, error.reason);
    return errorResponse(502, "VERIFY_FAILED", "The code could not be checked. Please try again.");
  }
}
