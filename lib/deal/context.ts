import { lineLabel, renderAction, renderValue } from "./lines";
import { TERM_NAMES } from "./state";
import type { Action, DealState, Party } from "./types";

/**
 * What the interpreter needs to know to understand the next turn, in plain English.
 * Built from the card only: no floor prices, no catalogue.
 */
export function dealContext(deal: DealState, party: Party, lastQuestion: Action | null): string {
  const lines = deal.lines.map((line) => {
    const quantity = line.quantity.value
      ? renderValue({ lineId: line.id, field: "quantity" }, line.quantity.value, "en-IN")
      : "quantity not said";
    const price = line.price.value
      ? `${renderValue({ lineId: line.id, field: "price" }, line.price.value, "en-IN")}${line.price.status === "needs_clarification" ? " (unit not clear)" : ""}`
      : "price not said";
    return `- ${lineLabel(line)}: ${quantity}, ${price}`;
  });
  const terms = TERM_NAMES.flatMap((term) => {
    const { value } = deal.terms[term];
    return value === null ? [] : `- ${term}: ${renderValue({ term }, value, "en-IN")}`;
  });
  const status = {
    negotiating: "Terms are still being discussed.",
    awaiting_confirmation: "The final terms were just read back. Both sides must say yes or no.",
    confirmed: "The deal is confirmed.",
  }[deal.phase];
  const question =
    lastQuestion && lastQuestion.to === party && !("silent" in lastQuestion)
      ? `Setu just asked this speaker: "${renderAction(deal, lastQuestion, "en-IN")}"`
      : "Setu has no open question for this speaker.";
  return [...lines, ...terms, status, question].join("\n");
}
