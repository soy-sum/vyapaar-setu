import { LABELS } from "@/lib/i18n/labels";
import { renderFloorNudge } from "@/lib/deal/lines";
import { floorBreaches } from "@/lib/deal/pricing";
import type { DealState } from "@/lib/deal/types";
import type { LanguageCode } from "@/lib/languages";

/** Seller's side only. Stays until the price on the card is back at or above the floor. */
export function FloorNudge({ deal, language }: { deal: DealState; language: LanguageCode }) {
  const breaches = floorBreaches(deal);
  if (breaches.length === 0) return null;
  return (
    <div role="alert" lang={language} className="rounded-xl border-2 border-notice-edge bg-notice px-4 py-2 text-notice-ink">
      {breaches.map(({ line, offer, floor }) => (
        <p key={line.id} className="font-semibold">
          {renderFloorNudge(offer, floor, line, language)}
        </p>
      ))}
      <p className="text-xs">{LABELS[language].privateNote}</p>
    </div>
  );
}
