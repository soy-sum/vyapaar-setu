import { isLanguageCode } from "@/lib/languages";
import { createTextToSpeech } from "@/lib/providers";
import { badRequest, checkTurnLimit, keyNotSet, respond } from "@/lib/server/http";
import { resolveKeys, usesOwnKey } from "@/lib/server/keys";

const MAX_TEXT = 1500;

export async function POST(request: Request) {
  const { sarvam } = resolveKeys(request.headers);
  if (!sarvam) return keyNotSet();

  const body = await request.json().catch(() => null);
  const text: unknown = body?.text;
  const language: unknown = body?.language;
  if (typeof text !== "string" || !text.trim() || text.length > MAX_TEXT) {
    return badRequest(`text must be 1 to ${MAX_TEXT} characters`);
  }
  if (!isLanguageCode(language)) return badRequest("language is not supported");

  return (
    checkTurnLimit(request.headers, usesOwnKey("sarvam")) ??
    respond(() => createTextToSpeech(sarvam).synthesize({ text, language }))
  );
}
