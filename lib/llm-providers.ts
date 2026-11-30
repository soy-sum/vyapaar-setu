export const LLM_PROVIDERS = ["gemini", "openai", "anthropic"] as const;
export type LlmProviderName = (typeof LLM_PROVIDERS)[number];

/** Used when no model is given. Others must name one: we have only tested this one. */
export const DEFAULT_MODELS: Partial<Record<LlmProviderName, string>> = { gemini: "gemini-3.5-flash-lite" };

/**
 * Whose key this is, from its own prefix. Null when unsure: a key is never sent to a
 * provider on a guess.
 */
export function providerFromKey(key: string): LlmProviderName | null {
  if (key.startsWith("sk-ant-")) return "anthropic";
  if (key.startsWith("sk-")) return "openai";
  if (key.startsWith("AIza") || key.startsWith("AQ.")) return "gemini";
  return null;
}
