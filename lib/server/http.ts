import { HEADERS } from "@/lib/headers";
import { ProviderError, type ProviderErrorCode } from "@/lib/providers/http";
import { turnOwner } from "./session";
import { maxTurns, takeTurn } from "./turn-limit";

export function errorResponse(status: number, error: string, message?: string): Response {
  return Response.json(message ? { error, message } : { error }, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export const keyNotSet = () => errorResponse(401, "KEY_NOT_SET");
export const badRequest = (message: string) => errorResponse(400, "BAD_REQUEST", message);

/** Returns a response to send back when this call may not go ahead, else null. */
export function checkTurnLimit(headers: Headers, ownKey = false): Response | null {
  // Another website must not spend this server's keys through a visitor's browser.
  if (headers.get("sec-fetch-site") === "cross-site") return errorResponse(403, "FORBIDDEN");
  // The limit protects this server's keys. People spending their own are not limited.
  if (ownKey) return null;
  const turn = headers.get(HEADERS.turn)?.slice(0, 64) || crypto.randomUUID();
  if (takeTurn(turnOwner(headers), turn)) return null;
  return errorResponse(
    429,
    "TURN_LIMIT_REACHED",
    `This demo session has used its ${maxTurns()} live turns. Try the sample deal, which has no limit.`,
  );
}

const PROVIDER_MESSAGES: Record<ProviderErrorCode, { status: number; message: string }> = {
  KEY_REJECTED: { status: 502, message: "The service rejected the API key. Check it in Settings." },
  RATE_LIMITED: { status: 503, message: "The service is busy. Please wait a moment and try again." },
  TIMEOUT: { status: 504, message: "Network issue, please try again." },
  BAD_RESPONSE: { status: 502, message: "The service sent an unusable reply. Please try again." },
  UNAVAILABLE: { status: 502, message: "Network issue, please try again." },
};

/** Runs a provider call without leaking provider errors (or keys) to the browser or the logs. */
export async function respond(work: () => Promise<unknown>): Promise<Response> {
  try {
    return Response.json(await work(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const code = error instanceof ProviderError ? error.code : "UNAVAILABLE";
    console.error("Provider call failed:", code, error instanceof ProviderError ? (error.status ?? "") : "");
    const { status, message } = PROVIDER_MESSAGES[code];
    return errorResponse(status, code, message);
  }
}
