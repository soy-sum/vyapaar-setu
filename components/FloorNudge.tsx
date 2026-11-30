import { formatINR } from "@/lib/deal/format";
import { labelsFor } from "@/lib/deal/labels";
import { lineLabel, phrasesFor } from "@/lib/deal/lines";
import { floorBreaches } from "@/lib/deal/pricing";
import type { DealState } from "@/lib/deal/types";
import { htmlLang, type LanguageCode } from "@/lib/languages";

/** Seller's side only. Stays until the price on the card is back at or above the floor. */
export function FloorNudge({ deal, language }: { deal: DealState; language: LanguageCode }) {
  const breaches = floorBreaches(deal);
  if (breaches.length === 0) return null;
  return (
    <div role="alert" lang={htmlLang(language)} className="rounded-xl border-2 border-notice-edge bg-notice px-4 py-2 text-notice-ink">
      {breaches.map(({ line, offer, floor }) => (
        <p key={line.id} className="font-semibold">
          {phrasesFor(language).floorNudge(formatINR(offer), formatINR(floor), lineLabel(line))}
        </p>
      ))}
      <p className="text-xs">{labelsFor(language).privateNote}</p>
    </div>
  );
}
