// M2 relay translation with Gemini Flash-Lite: plain text, first person, numbers kept.
// M3 replaces this with the prototype's translation-plus-deal-terms prompt.

import { inScript } from "@/lib/deal/ground";
import { getLanguage, type LanguageCode } from "@/lib/languages";
import { SCRIPT_NAMES } from "@/lib/providers/interpret-prompt";

export interface Translator {
  translate(input: { text: string; from: LanguageCode; to: LanguageCode; signal?: AbortSignal }): Promise<string>;
}

export function translationPrompt(from: LanguageCode, to: LanguageCode): string {
  return [
    "You are the interpreter on a phone call between an Indian seller and a buyer negotiating a business deal.",
    `Translate what the speaker said from ${getLanguage(from).name} into ${getLanguage(to).name}.`,
    "Speak as the speaker, in the first person, naturally and briefly, the way it would be said on a phone.",
    "Keep every number, unit, product code and size exactly as said, writing numbers in digits. Never add, drop or change a number.",
    "Do not answer, add opinions, or explain. Output only the translation.",
    `Write it in ${SCRIPT_NAMES[to]}.`,
  ].join("\n");
}

export class GeminiTranslator implements Translator {
  /** Which thinking setting the model accepted (newer models take thinkingLevel). */
  private thinking: object | null = { thinkingLevel: "minimal" };

  constructor(private readonly apiKey: string, private readonly model = "gemini-3.5-flash-lite", private readonly fetchImpl: typeof fetch = fetch) {}

  private async ask(system: string, text: string, signal?: AbortSignal): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model.replace(/^models\//, ""))}:generateContent`;
    const send = (thinking: object | null) =>
      this.fetchImpl(url, {
        method: "POST",
        signal,
        headers: { "x-goog-api-key": this.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text }] }],
          generationConfig: { temperature: 0, ...(thinking ? { thinkingConfig: thinking } : {}) },
        }),
      });
    let response = await send(this.thinking);
    if (response.status === 400 && this.thinking) {
      // Older models take a thinking budget instead; then try with no setting at all.
      this.thinking = "thinkingLevel" in this.thinking ? { thinkingBudget: 0 } : null;
      response = await send(this.thinking);
      if (response.status === 400 && this.thinking) {
        this.thinking = null;
        response = await send(null);
      }
    }
    if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? "KEY_REJECTED" : `LLM_${response.status}`);
    const json = (await response.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
    return (json.candidates?.[0]?.content?.parts ?? []).map((p) => (p.thought ? "" : (p.text ?? ""))).join("").trim();
  }

  async translate({ text, from, to, signal }: { text: string; from: LanguageCode; to: LanguageCode; signal?: AbortSignal }): Promise<string> {
    const system = translationPrompt(from, to);
    const first = await this.ask(system, text, signal);
    if (first && inScript(first, to)) return first;
    // Seen with the prototype: Hindi written in Urdu script. Ask once more, saying so.
    const second = await this.ask(`${system}\nYour last reply was in the wrong script. Use ${SCRIPT_NAMES[to]} only.`, text, signal);
    if (!second || !inScript(second, to)) throw new Error("WRONG_SCRIPT");
    return second;
  }
}
