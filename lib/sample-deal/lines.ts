import { createDeal, didntCatch, processTurn } from "@/lib/deal/engine";
import { renderAction } from "@/lib/deal/lines";
import type { Party } from "@/lib/deal/types";
import { SETU_LINES } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";
import { SAMPLE_LANGUAGES, SAMPLE_SCRIPT } from "./script";

export interface SampleLine {
  text: string;
  language: LanguageCode;
  /** Whose voice: one of the two people, or Setu. */
  voice: Party | "setu";
}

/** Every line heard in the sample deal, found by really playing it through the engine. */
export function sampleLines(): SampleLine[] {
  const lines = new Map<string, SampleLine>();
  const add = (line: SampleLine) => {
    const key = `${line.language}|${line.text}`;
    // The people's own lines come first, so a shared phrase keeps the speaker's voice.
    if (!lines.has(key) || line.voice !== "setu") lines.set(key, line);
  };
  for (const party of ["seller", "buyer"] as const) {
    const language = SAMPLE_LANGUAGES[party];
    add({ text: SETU_LINES[language].greeting, language, voice: "setu" });
  }
  let state = createDeal();
  for (const step of SAMPLE_SCRIPT) {
    if (step.spokenText) add({ text: step.spokenText, language: step.lang, voice: step.side });
    if (step.kind === "consent") continue;
    const result =
      step.kind === "unclear"
        ? didntCatch(state, step.side)
        : processTurn(state, { id: step.id, party: step.side, at: 0, extraction: step.extraction });
    state = result.state;
    for (const action of result.actions) {
      if ("silent" in action) continue;
      const language = SAMPLE_LANGUAGES[action.to];
      add({ text: renderAction(state, action, language), language, voice: "setu" });
    }
  }
  return [...lines.values()];
}
