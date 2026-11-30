/** Header names shared by the browser client and our own API routes (SPEC 10). */
export const HEADERS = {
  sarvamKey: "x-sarvam-key",
  llmProvider: "x-llm-provider",
  llmKey: "x-llm-key",
  llmModel: "x-llm-model",
  turn: "x-turn-id",
} as const;
