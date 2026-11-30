const COOKIE = "vs_session";
const VALID = /^[0-9a-f]{32}$/;

export function readSession(headers: Headers): string | null {
  const pair = (headers.get("cookie") ?? "")
    .split(";")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${COOKIE}=`));
  const value = pair?.slice(COOKIE.length + 1) ?? "";
  return VALID.test(value) ? value : null;
}

/** A Set-Cookie value for a visitor who has no session yet. It ends with the browser. */
export function newSessionCookie(request: Request): string {
  const secure = request.headers.get("x-forwarded-proto") === "https" || request.url.startsWith("https:");
  const id = crypto.randomUUID().replaceAll("-", "");
  return `${COOKIE}=${id}; Path=/api; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/**
 * Whose turns these are. Callers without the cookie share one allowance per address, so
 * dropping the cookie does not give unlimited turns.
 */
export function turnOwner(headers: Headers): string {
  const session = readSession(headers);
  if (session) return session;
  return `address:${(headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim().slice(0, 64)}`;
}
