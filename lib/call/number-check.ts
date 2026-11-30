import { translationKeepsNumbers } from "@/lib/deal/ground";
import { formatINR, formatNumber } from "@/lib/deal/format";
import { renderTerm } from "@/lib/deal/lines";
import { numbersIn, readable } from "@/lib/deal/numbers";
import { getField, getLine } from "@/lib/deal/state";
import type { DealState, Extraction, FieldRef, Price, Quantity } from "@/lib/deal/types";
import { fill, SETU_LINES } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";

const unique = (list: string[]) => [...new Set(list)];
const days = (count: number, language: LanguageCode) => fill(SETU_LINES[language].days, { days: formatNumber(count) });

/**
 * What to show under a translation that contains numbers. Runs the real check on the real
 * words, and needs every number in them to have been readable. It compares the numbers, not
 * which thing each belongs to: the read-back is what confirms that.
 */
export function checkedNumbers(
  extraction: Extraction | undefined,
  transcript: string,
  spoken: string,
  language: LanguageCode,
): string[] | undefined {
  if (!extraction || numbersIn(spoken).length === 0) return undefined;
  if (extraction.numbers !== "checked" || !readable(transcript) || !translationKeepsNumbers(extraction, transcript)) return undefined;
  const shown = unique([
    ...extraction.items.flatMap((item) => [
      ...(item.price === null ? [] : [formatINR(item.price)]),
      ...(item.size_mm === null ? [] : [`${item.size_mm} mm`]),
      ...(item.quantity === null ? [] : [formatNumber(item.quantity)]),
    ]),
    ...(extraction.terms.credit_days === null ? [] : [days(extraction.terms.credit_days, language)]),
    ...(extraction.terms.delivery_days === null ? [] : [days(extraction.terms.delivery_days, language)]),
  ]);
  return shown.length > 0 ? shown : unique(numbersIn(spoken).map(formatNumber));
}

/** For a sentence built from the deal card, whose numbers come from the record itself. */
export function numbersInRefs(state: DealState, refs: FieldRef[], language: LanguageCode): string[] {
  return unique(
    refs.flatMap((ref) => {
      const { value } = getField(state, ref);
      if (value === null) return [];
      if ("term" in ref) return typeof value === "number" ? [days(value, language)] : [renderTerm(ref.term, value, language)].filter((text) => /\d/.test(text));
      const { sizeMm } = getLine(state, ref.lineId);
      const amount = (value as Price | Quantity).amount;
      return [ref.field === "price" ? formatINR(amount) : formatNumber(amount), ...(sizeMm ? [`${sizeMm} mm`] : [])];
    }),
  );
}
