import { createEmptyDeal } from "@/lib/deal/state";
import { isLanguageCode } from "@/lib/languages";
import { createDealExtractor, createTranslator } from "@/lib/providers";
import { badRequest, checkTurnLimit, keyNotSet, respond } from "@/lib/server/http";
import { resolveKeys } from "@/lib/server/keys";

const MAX_TEXT = 2000;

export async function POST(request: Request) {
  const { llm } = resolveKeys(request.headers);
  if (!llm) return keyNotSet();

  const body = await request.json().catch(() => null);
  const text: unknown = body?.text;
  const from: unknown = body?.from;
  const to: unknown = body?.to;
  const party: unknown = body?.party;
  if (typeof text !== "string" || !text.trim() || text.length > MAX_TEXT) {
    return badRequest(`text must be 1 to ${MAX_TEXT} characters`);
  }
  if (!isLanguageCode(from) || !isLanguageCode(to)) return badRequest("language is not supported");
  if (party !== "seller" && party !== "buyer") return badRequest("party must be seller or buyer");

  return (
    checkTurnLimit(request.headers) ??
    respond(async () => {
      // Stub: the current deal card will come from the request once extraction is built.
      const deal = createEmptyDeal();
      const [translation, extraction] = await Promise.all([
        createTranslator(llm).translate({ text, from, to }),
        createDealExtractor(llm).extract({ text, language: from, party, deal }),
      ]);
      return { translated: translation.text, update: extraction.update };
    })
  );
}
