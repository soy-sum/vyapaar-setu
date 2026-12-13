import Anthropic from "@anthropic-ai/sdk";
import { parseExtraction } from "@/lib/deal/extraction";
import { cardNumbersMatch, groundExtraction, inScript, translationKeepsNumbers } from "@/lib/deal/ground";
import type { Extraction } from "@/lib/deal/types";
import type { LlmProviderName } from "@/lib/llm-providers";
import { errorForStatus, postWithFallback, PROVIDER_TIMEOUT_MS, ProviderError } from "./http";
import { EXTRACTION_SCHEMA, SCRIPT_NAMES, SYSTEM_PROMPT, userPrompt } from "./interpret-prompt";
import type { DealExtractor, ExtractInput } from "./types";

export interface LlmConfig {
  provider: LlmProviderName;
  apiKey: string;
  model: string;
  /**
   * For OpenAI-compatible APIs (Groq, Cerebras), set only by the call server from its own named
   * settings. The web app never sets it, so a browser key only ever goes to its own provider.
   */
  baseUrl?: string;
}

/** Used when a model takes no schema, so it still knows the shape. */
const SYSTEM_WITH_SCHEMA = `${SYSTEM_PROMPT}\n\nJSON schema:\n${JSON.stringify(EXTRACTION_SCHEMA)}`;

async function gemini({ apiKey, model }: LlmConfig, prompt: string): Promise<string> {
  const name = model.replace(/^models\//, "");
  const body = (system: string, generationConfig: object) => ({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0, responseMimeType: "application/json", ...generationConfig },
  });
  const result = (await postWithFallback(
    `gemini:${name}`,
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(name)}:generateContent`,
    { "x-goog-api-key": apiKey },
    [
      body(SYSTEM_PROMPT, { responseJsonSchema: EXTRACTION_SCHEMA, thinkingConfig: { thinkingLevel: "minimal" } }),
      body(SYSTEM_PROMPT, { responseJsonSchema: EXTRACTION_SCHEMA, thinkingConfig: { thinkingBudget: 0 } }),
      body(SYSTEM_WITH_SCHEMA, {}),
    ],
  )) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] } | null;
  return (result?.candidates?.[0]?.content?.parts ?? []).map((part) => (part.thought ? "" : (part.text ?? ""))).join("");
}

async function openai({ apiKey, model, baseUrl }: LlmConfig, prompt: string): Promise<string> {
  const body = (system: string, extra: object) => ({
    model,
    messages: [{ role: "system", content: system }, { role: "user", content: prompt }],
    ...extra,
  });
  const schema = {
    response_format: { type: "json_schema", json_schema: { name: "turn", strict: true, schema: EXTRACTION_SCHEMA } },
  };
  const result = (await postWithFallback(
    `openai:${model}`,
    `${baseUrl ?? "https://api.openai.com/v1"}/chat/completions`,
    { Authorization: `Bearer ${apiKey}` },
    [
      body(SYSTEM_PROMPT, { ...schema, temperature: 0 }),
      // Reasoning models refuse a temperature.
      body(SYSTEM_PROMPT, { ...schema, reasoning_effort: "low" }),
      body(SYSTEM_WITH_SCHEMA, { response_format: { type: "json_object" } }),
    ],
  )) as { choices?: { message?: { content?: string | null } }[] } | null;
  return result?.choices?.[0]?.message?.content ?? "";
}

/** Claude models that rejected the effort setting. */
const noEffort = new Set<string>();

async function anthropic({ apiKey, model }: LlmConfig, prompt: string): Promise<string> {
  // authToken null: never mix in other credentials from the server's environment.
  const client = new Anthropic({ apiKey, authToken: null, baseURL: "https://api.anthropic.com", maxRetries: 0, timeout: PROVIDER_TIMEOUT_MS });
  const ask = (effort: boolean) =>
    client.messages.create({
      model,
      max_tokens: 4000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: prompt }],
      output_config: {
        format: { type: "json_schema", schema: EXTRACTION_SCHEMA },
        ...(effort ? { effort: "low" as const } : {}),
      },
    });
  try {
    const effort = !noEffort.has(model);
    const message = await ask(effort).catch((error: unknown) => {
      if (!effort || !(error instanceof Anthropic.BadRequestError)) throw error;
      noEffort.add(model);
      return ask(false);
    });
    if (message.stop_reason === "refusal") throw new ProviderError("BAD_RESPONSE");
    return message.content.map((block) => (block.type === "text" ? block.text : "")).join("");
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (error instanceof Anthropic.APIConnectionTimeoutError) throw new ProviderError("TIMEOUT");
    if (error instanceof Anthropic.APIError && error.status) throw errorForStatus(error.status);
    throw new ProviderError("UNAVAILABLE");
  }
}

const CALLS = { gemini, openai, anthropic };

export class LlmProvider implements DealExtractor {
  /**
   * The AI's last answer as proposed, before our checks ("Behind the call", 13 Dec), and whether
   * it was asked again. Read-only notes: nothing here changes what is returned.
   */
  lastProposal: Extraction | null = null;
  lastRetried = false;

  constructor(private readonly config: LlmConfig) {}

  async extract(input: ExtractInput): Promise<Extraction> {
    const prompt = userPrompt(input);
    const first = await this.ask(prompt);
    this.lastProposal = first;
    this.lastRetried = false;
    const problems = this.problems(first, input);
    if (problems.length === 0) return groundExtraction(first, input.text);
    // Seen in practice: Hindi in Urdu script. Ask once more, saying what was wrong.
    const second = await this.ask(`${prompt}\n\nYour last reply was rejected. ${problems.join(" ")}`);
    this.lastRetried = true;
    if (!inScript(second.translation, input.to)) throw new ProviderError("BAD_RESPONSE");
    // If its numbers are still wrong, this stops the translation from being spoken.
    return groundExtraction(second, input.text);
  }

  private problems(reply: Extraction, input: ExtractInput): string[] {
    return [
      ...(inScript(reply.translation, input.to) ? [] : [`The translation was in the wrong script. Write it in ${SCRIPT_NAMES[input.to]}.`]),
      ...(cardNumbersMatch(reply, input.text)
        ? []
        : ["The items or terms held a number that is not in the transcript. Record only numbers that were said."]),
      ...(translationKeepsNumbers(reply, input.text)
        ? []
        : ["Keep every number in the translation exactly as spoken, in digits: do not change, drop or add any."]),
    ];
  }

  private async ask(prompt: string): Promise<Extraction> {
    const reply = await CALLS[this.config.provider](this.config, prompt);
    try {
      return parseExtraction(JSON.parse(reply.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "")));
    } catch {
      throw new ProviderError("BAD_RESPONSE");
    }
  }
}
