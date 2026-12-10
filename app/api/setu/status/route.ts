import { callServer, guard } from "@/lib/finale/api";
import { dbConfig } from "@/lib/finale/db";
import { readSession } from "@/lib/finale/session";

export const dynamic = "force-dynamic";

/** What is set up, as true or false only. */
export async function GET(request: Request) {
  // The passcode check is the only part that may answer 401, so the app knows to ask for it.
  const refused = guard(request);
  if (refused) return refused;
  return Response.json(
    { database: dbConfig() !== null, callServer: callServer() !== null, signedIn: readSession(request.headers.get("cookie")) !== null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
