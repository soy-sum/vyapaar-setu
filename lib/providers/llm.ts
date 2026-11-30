import type { LlmProviderName } from "@/lib/llm-providers";
import { NotImplementedError, type DealExtractor, type Translator } from "./types";
import type { Extraction } from "@/lib/deal/types";


export interface LlmConfig {
  provider: LlmProviderName;
  apiKey: string;
  model: string;
}

// Stub: one HTTP call per provider is added in the extraction step.
export class LlmProvider implements Translator, DealExtractor {
  constructor(private readonly config: LlmConfig) {}

  async translate(): Promise<{ text: string }> {
    throw new NotImplementedError(`${this.config.provider} translation`);
  }

  async extract(): Promise<Extraction> {
    throw new NotImplementedError(`${this.config.provider} deal extraction`);
  }
}
