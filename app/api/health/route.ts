import { keyPresence } from "@/lib/server/keys";
import { newSessionCookie, readSession } from "@/lib/server/session";
import { maxTurns } from "@/lib/server/turn-limit";

export const dynamic = "force-dynamic";

/** Which keys are present (true or false only), and the visitor's session cookie. */
export async function GET(request: Request) {
  const { sarvam, llm, server } = keyPresence(request.headers);
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (!readSession(request.headers)) headers.set("Set-Cookie", newSessionCookie(request));
  return Response.json(
    { status: "ok", sarvam, llm, mode: sarvam && llm ? "live" : "no_key", server, maxTurns: maxTurns() },
    { headers },
  );
}
