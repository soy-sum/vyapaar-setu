import { HEADERS } from "@/lib/headers";
import { DEFAULT_MODELS, LLM_PROVIDERS, providerFromKey, type LlmProviderName } from "@/lib/llm-providers";
import type { LlmConfig } from "@/lib/providers/llm";

/** Blank values and untouched .env.example placeholders count as not set. */
function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && !trimmed.startsWith("your_") ? trimmed : null;
}

function toProvider(value: string | null): LlmProviderName | null {
  const name = value?.toLowerCase();
  return LLM_PROVIDERS.find((provider) => provider === name) ?? null;
}

function toLlm(provider: string | null, apiKey: string | null, model: string | null): LlmConfig | null {
  if (!apiKey) return null;
  // A provider that was named but not recognised is a mistake to fix, not to guess around.
  const name = provider ? toProvider(provider) : providerFromKey(apiKey);
  const chosenModel = model ?? (name && DEFAULT_MODELS[name]);
  return name && chosenModel ? { provider: name, apiKey, model: chosenModel } : null;
}

export interface ResolvedKeys {
  sarvam: string | null;
  llm: LlmConfig | null;
}

function fromEnv(): ResolvedKeys {
  const env = process.env;
  return {
    sarvam: clean(env.SARVAM_API_KEY),
    llm: toLlm(clean(env.LLM_PROVIDER), clean(env.LLM_API_KEY), clean(env.LLM_MODEL)),
  };
}

function fromHeaders(headers: Headers): ResolvedKeys {
  return {
    sarvam: clean(headers.get(HEADERS.sarvamKey)),
    llm: toLlm(
      clean(headers.get(HEADERS.llmProvider)),
      clean(headers.get(HEADERS.llmKey)),
      clean(headers.get(HEADERS.llmModel)),
    ),
  };
}

/**
 * Env keys first, then the user's own keys from request headers. The LLM provider, key and
 * model are taken together, so one source's key is never sent to the other's provider.
 */
export function resolveKeys(headers: Headers): ResolvedKeys {
  const env = fromEnv();
  const own = fromHeaders(headers);
  return { sarvam: env.sarvam ?? own.sarvam, llm: env.llm ?? own.llm };
}

/** Is this caller using their own key for that service? */
export function usesOwnKey(service: "sarvam" | "llm"): boolean {
  return fromEnv()[service] === null;
}

/** Booleans only: safe to return to the browser. */
export function keyPresence(headers: Headers) {
  const env = fromEnv();
  const keys = resolveKeys(headers);
  return {
    sarvam: keys.sarvam !== null,
    llm: keys.llm !== null,
    server: { sarvam: env.sarvam !== null, llm: env.llm !== null },
  };
}
