import { renderFloorNudge } from "@/lib/deal/lines";
import { floorBreaches } from "@/lib/deal/pricing";
import type { DealState } from "@/lib/deal/types";
import { LABELS } from "@/lib/i18n/labels";
import type { LanguageCode } from "@/lib/languages";
import { LockIcon } from "./Icons";

/** Seller's side only. Lines in `except` already show their warning on an offer tile. Stays until the price on the card is back at or above the floor. */
export function FloorNudge({ deal, language, except = [] }: { deal: DealState; language: LanguageCode; except?: string[] }) {
  const breaches = floorBreaches(deal).filter(({ line }) => !except.includes(line.id));
  if (breaches.length === 0) return null;
  return (
    <div role="alert" lang={language} className="flex animate-pulse-twice gap-3 rounded-xl border border-attention-edge bg-attention px-4 py-3 text-attention-ink">
      <LockIcon className="mt-0.5 size-5" />
      <div>
        {breaches.map(({ line, offer, floor }) => (
          <p key={line.id} className="text-base font-semibold text-attention-strong">{renderFloorNudge(offer, floor, line, language)}</p>
        ))}
        <p className="text-[13px]">
          {LABELS[language].privateNote}
          {language !== "en-IN" && <span lang="en"> · Only you can see this</span>}
        </p>
      </div>
    </div>
  );
}
