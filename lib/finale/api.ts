// Shared by the /api/setu routes (server only).

import { createHash, timingSafeEqual } from "node:crypto";
import { errorResponse } from "@/lib/server/http";
import { Db, dbConfig, DbError, DB_KEYS } from "./db";
import { readSession } from "./session";

export const PASSCODE_HEADER = "x-setu-passcode";

const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

const setting = (name: string) => {
  const v = process.env[name]?.trim();
  return v && !v.startsWith("your_") ? v : undefined;
};

/**
 * Refuses other websites, and, when SETU_PASSCODE is set, anyone without it or a phone sign-in
 * (SPEC 14.8). On a public deploy this keeps the seller's floor prices private and stops
 * strangers placing calls.
 */
export function guard(request: Request): Response | null {
  if (request.headers.get("sec-fetch-site") === "cross-site") return errorResponse(403, "FORBIDDEN");
  const passcode = setting("SETU_PASSCODE");
  if (passcode && !same(request.headers.get(PASSCODE_HEADER) ?? "", passcode) && !readSession(request.headers.get("cookie"))) {
    return errorResponse(401, "PASSCODE_REQUIRED", "Sign in with your phone, or enter the passcode.");
  }
  return null;
}

export const notSet = (missing: readonly string[]) =>
  Response.json({ error: "KEY_NOT_SET", missing }, { status: 503, headers: { "Cache-Control": "no-store" } });

/** Runs work with the database, or says which settings are missing. Never leaks keys. */
export async function withDb(request: Request, work: (db: Db) => Promise<unknown>): Promise<Response> {
  const refused = guard(request);
  if (refused) return refused;
  const config = dbConfig();
  if (!config) return notSet(DB_KEYS);
  try {
    return Response.json(await work(new Db(config)), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Response) return error;
    if (error instanceof DbError) {
      console.error("Supabase request failed:", error.code, error.status ?? "");
      const status = error.code === "NOT_FOUND" ? 404 : error.code === "DB_REJECTED" ? 502 : 502;
      const message = error.code === "DB_REJECTED" ? "Supabase rejected the key. Check SUPABASE_SERVICE_ROLE_KEY." : error.code === "NOT_FOUND" ? "Not found." : "Supabase did not answer. Please try again.";
      return errorResponse(status, error.code, message);
    }
    console.error("Setu request failed:", (error as Error).message);
    return errorResponse(500, "SERVER_ERROR");
  }
}

/** Throw this from inside withDb to answer with a 400. */
export const invalid = (message: string) => errorResponse(400, "BAD_REQUEST", message);

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Where the call server is, and the secret it expects. */
export function callServer(): { url: string; secret: string } | null {
  const url = setting("CALL_SERVER_URL");
  const secret = setting("WEBHOOK_SECRET");
  return url && secret ? { url: url.replace(/\/+$/, ""), secret } : null;
}
