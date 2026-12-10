// The seller's sign-in session (SPEC-phone-calls 14.8): after Supabase checks her phone code, the
// app keeps a signed, http-only cookie. Server only. The signing key is derived from the service
// key, so no new setting is needed; without Supabase there is no sign-in (the passcode still works).

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "setu_seller";
const DAYS = 30;

const secret = () => {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return key && !key.startsWith("your_") ? createHash("sha256").update(`setu-session:${key}`).digest() : null;
};

export interface Session {
  sellerId: string;
  /** Expires, ms since 1970. */
  exp: number;
}

const sign = (payload: string, key: Buffer) => createHmac("sha256", key).update(payload).digest("base64url");

export function makeSession(sellerId: string, now = Date.now()): string | null {
  const key = secret();
  if (!key) return null;
  const payload = Buffer.from(JSON.stringify({ sellerId, exp: now + DAYS * 86_400_000 } satisfies Session)).toString("base64url");
  return `${payload}.${sign(payload, key)}`;
}

export function readSession(cookieHeader: string | null, now = Date.now()): Session | null {
  const key = secret();
  if (!key || !cookieHeader) return null;
  const raw = cookieHeader.split(/;\s*/).find((part) => part.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1);
  const [payload, signature] = raw?.split(".") ?? [];
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload, key));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString()) as Session;
    return typeof session.sellerId === "string" && session.exp > now ? session : null;
  } catch {
    return null;
  }
}

export function sessionCookie(value: string, secure: boolean): string {
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DAYS * 86_400}${secure ? "; Secure" : ""}`;
}

export const clearedCookie = `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

/** "98000 00001" → "+919800000001" (Supabase wants E.164). */
export function e164(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length >= 11 && digits.length <= 13) return `+${digits}`;
  return null;
}

/** The same Indian number written two ways. */
export const samePhone = (a: string | null | undefined, b: string | null | undefined) => {
  if (!a || !b) return false;
  return e164(a) !== null && e164(a) === e164(b);
};
