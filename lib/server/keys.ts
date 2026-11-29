import { HEADERS } from "@/lib/headers";
import { LLM_PROVIDERS, type LlmProviderName } from "@/lib/llm-providers";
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
  const name = toProvider(provider);
  return name && apiKey && model ? { provider: name, apiKey, model } : null;
}

export interface ResolvedKeys {
  sarvam: string | null;
  llm: LlmConfig | null;
}

/** Env keys first, then the user's own keys from request headers. */
export function resolveKeys(headers: Headers): ResolvedKeys {
  const env = process.env;
  return {
    sarvam: clean(env.SARVAM_API_KEY) ?? clean(headers.get(HEADERS.sarvamKey)),
    // Provider, key and model are taken together so one source's key is never
    // sent to the other source's provider.
    llm:
      toLlm(clean(env.LLM_PROVIDER), clean(env.LLM_API_KEY), clean(env.LLM_MODEL)) ??
      toLlm(
        clean(headers.get(HEADERS.llmProvider)),
        clean(headers.get(HEADERS.llmKey)),
        clean(headers.get(HEADERS.llmModel)),
      ),
  };
}

/** Booleans only: safe to return to the browser. */
export function keyPresence(headers: Headers) {
  const env = process.env;
  const keys = resolveKeys(headers);
  return {
    env: {
      SARVAM_API_KEY: clean(env.SARVAM_API_KEY) !== null,
      LLM_PROVIDER: toProvider(clean(env.LLM_PROVIDER)) !== null,
      LLM_API_KEY: clean(env.LLM_API_KEY) !== null,
      LLM_MODEL: clean(env.LLM_MODEL) !== null,
    },
    available: { sarvam: keys.sarvam !== null, llm: keys.llm !== null },
  };
}
