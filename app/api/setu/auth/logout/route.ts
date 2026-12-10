import { clearedCookie } from "@/lib/finale/session";

export const dynamic = "force-dynamic";

export function POST() {
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store", "Set-Cookie": clearedCookie } });
}
