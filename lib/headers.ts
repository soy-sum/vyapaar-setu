/** Header names shared by the browser client and our own API routes. */
export const HEADERS = {
  sarvamKey: "x-sarvam-api-key",
  llmProvider: "x-llm-provider",
  llmKey: "x-llm-api-key",
  llmModel: "x-llm-model",
  session: "x-session-id",
  turn: "x-turn-id",
} as const;
