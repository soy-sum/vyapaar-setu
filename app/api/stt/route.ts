import { isLanguageCode } from "@/lib/languages";
import { createSpeechToText } from "@/lib/providers";
import { badRequest, checkTurnLimit, errorResponse, keyNotSet, respond } from "@/lib/server/http";
import { resolveKeys, usesOwnKey } from "@/lib/server/keys";

const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

export async function POST(request: Request) {
  const { sarvam } = resolveKeys(request.headers);
  if (!sarvam) return keyNotSet();

  const form = await request.formData().catch(() => null);
  const audio = form?.get("audio");
  const language = form?.get("language");
  if (!(audio instanceof Blob) || audio.size === 0) return badRequest("audio file is required");
  if (audio.size > MAX_AUDIO_BYTES) return errorResponse(413, "AUDIO_TOO_LARGE", "Please keep each turn shorter.");
  if (!isLanguageCode(language)) return badRequest("language is not supported");

  return (
    checkTurnLimit(request.headers, usesOwnKey("sarvam")) ??
    respond(() => createSpeechToText(sarvam).transcribe({ audio, language }))
  );
}
