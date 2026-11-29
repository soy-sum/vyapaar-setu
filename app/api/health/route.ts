import { keyPresence } from "@/lib/server/keys";
import { maxTurns } from "@/lib/server/turn-limit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { env, available } = keyPresence(request.headers);
  return Response.json(
    {
      status: "ok",
      mode: available.sarvam && available.llm ? "live" : "no-key",
      keys: env,
      available,
      maxTurns: maxTurns(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
