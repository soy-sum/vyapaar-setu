export const LLM_PROVIDERS = ["openai", "anthropic", "gemini"] as const;
export type LlmProviderName = (typeof LLM_PROVIDERS)[number];
