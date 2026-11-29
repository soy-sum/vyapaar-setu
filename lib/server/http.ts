import { HEADERS } from "@/lib/headers";
import { NotImplementedError } from "@/lib/providers/types";
import { maxTurns, takeTurn } from "./turn-limit";

export function errorResponse(status: number, error: string, message?: string): Response {
  return Response.json(message ? { error, message } : { error }, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export const keyNotSet = () => errorResponse(401, "KEY_NOT_SET");
export const badRequest = (message: string) => errorResponse(400, "BAD_REQUEST", message);

/** Returns a response to send back when the session is out of turns, else null. */
export function checkTurnLimit(headers: Headers): Response | null {
  const session = headers.get(HEADERS.session)?.slice(0, 64) || "anonymous";
  const turn = headers.get(HEADERS.turn)?.slice(0, 64) || crypto.randomUUID();
  if (takeTurn(session, turn)) return null;
  return errorResponse(
    429,
    "TURN_LIMIT_REACHED",
    `This demo session has used its ${maxTurns()} live turns. Open a new tab to start again, or try the sample deal.`,
  );
}

/** Runs a provider call without leaking provider errors (or keys) to the browser. */
export async function respond(work: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await work(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof NotImplementedError) {
      return errorResponse(501, "NOT_IMPLEMENTED", "This feature is not built yet.");
    }
    console.error("Provider call failed:", error instanceof Error ? error.name : "unknown");
    return errorResponse(502, "PROVIDER_ERROR", "The voice service did not respond. Please try again.");
  }
}
