// The WhatsApp deal summary after a call (SPEC-phone-calls 14.7): text, no PDF, in each person's
// language, built from the deal's terms with the read-back templates (never from the LLM).

import { formatINR } from "@/lib/deal/format";
import { renderReadBack } from "@/lib/deal/lines";
import { computeTotals } from "@/lib/deal/pricing";
import type { DealState, Party } from "@/lib/deal/types";
import { MESSAGES } from "@/lib/i18n/messages";
import { fill, SETU_LINES } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";

/**
 * The summary for one side, or null when the terms are too incomplete to state (nothing to
 * confirm). `agreed`: both said yes on the call; otherwise it says "not confirmed yet".
 */
export function summaryText(state: DealState, language: LanguageCode, reader: Party, names: { seller: string; buyer: string }, agreed: boolean): string | null {
  const totals = computeTotals(state);
  let terms: string;
  try {
    terms = renderReadBack(state, language, reader).replace(SETU_LINES[language].readBackEnding, "").trim();
  } catch {
    return null;
  }
  if (!totals) return null;
  const m = MESSAGES[language];
  const lines = [
    `*${fill(agreed ? m.summaryAgreed : m.summaryDraft, { seller: names.seller })}*`,
    terms,
    `*${fill(m.total, { total: formatINR(totals.total) })}*`,
  ];
  if (reader === "buyer") lines.push(m.askReply);
  else lines.unshift(fill(m.sellerCopy, { buyer: names.buyer }));
  return lines.join("\n\n").slice(0, 1024);
}
