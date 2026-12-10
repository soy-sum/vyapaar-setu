// Passes a seller action to the call server (bill, reminder), which holds the PDF code and the
// WhatsApp client. Server only; answers in plain words.

import { errorResponse } from "@/lib/server/http";
import { callServer, notSet } from "./api";

const REFUSED: Record<string, string> = {
  NOT_CONFIRMED: "The buyer has not confirmed the order yet.",
  NOT_BILLED: "Send the bill first.",
  NO_TERMS: "This deal has no agreed items yet.",
  LINE_INCOMPLETE: "An item has no quantity or rate in units. Agree it on a call first.",
  BAD_DATE: "Choose a valid bill date.",
  NOT_FOUND: "That deal was not found.",
  KEY_NOT_SET: "The call server is missing its database settings.",
};

export async function toCallServer(path: string, body: unknown, options: { pdf?: boolean } = {}): Promise<Response> {
  const server = callServer();
  if (!server) return notSet(["CALL_SERVER_URL", "WEBHOOK_SECRET"]);
  let response: Response;
  try {
    response = await fetch(`${server.url}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-webhook-secret": server.secret },
      body: JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    return errorResponse(502, "CALL_SERVER_DOWN", "The call server did not answer. Is it running?");
  }
  if (response.ok && options.pdf) {
    return new Response(await response.arrayBuffer(), { headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store" } });
  }
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown> & { error?: string };
  if (response.ok) return Response.json(json, { headers: { "Cache-Control": "no-store" } });
  return errorResponse(response.status, json.error ?? "FAILED", REFUSED[json.error ?? ""] ?? "That did not go through. Please try again.");
}
