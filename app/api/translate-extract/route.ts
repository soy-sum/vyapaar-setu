import { isLanguageCode } from "@/lib/languages";
import { createDealExtractor } from "@/lib/providers";
import { badRequest, checkTurnLimit, keyNotSet, respond } from "@/lib/server/http";
import { resolveKeys, usesOwnKey } from "@/lib/server/keys";

const MAX_TEXT = 2000;
const MAX_CONTEXT = 4000;

export async function POST(request: Request) {
  const { llm } = resolveKeys(request.headers);
  if (!llm) return keyNotSet();

  const body = await request.json().catch(() => null);
  const text: unknown = body?.text;
  const from: unknown = body?.from;
  const to: unknown = body?.to;
  const party: unknown = body?.party;
  const context: unknown = body?.context ?? "";
  if (typeof text !== "string" || !text.trim() || text.length > MAX_TEXT) {
    return badRequest(`text must be 1 to ${MAX_TEXT} characters`);
  }
  if (typeof context !== "string" || context.length > MAX_CONTEXT) {
    return badRequest(`context must be at most ${MAX_CONTEXT} characters`);
  }
  if (!isLanguageCode(from) || !isLanguageCode(to)) return badRequest("language is not supported");
  if (party !== "seller" && party !== "buyer") return badRequest("party must be seller or buyer");

  return (
    checkTurnLimit(request.headers, usesOwnKey("llm")) ??
    respond(() => createDealExtractor(llm).extract({ text, from, to, party, context }))
  );
}
