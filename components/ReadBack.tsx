import { labelsFor } from "@/lib/deal/labels";
import { renderReadBack } from "@/lib/deal/lines";
import { canApprove } from "@/lib/deal/state";
import type { DealState, Party } from "@/lib/deal/types";
import { htmlLang, type LanguageCode } from "@/lib/languages";

interface Props {
  deal: DealState;
  party: Party;
  language: LanguageCode;
}

export function ReadBack({ deal, party, language }: Props) {
  if (deal.phase === "negotiating" || deal.pending.length > 0) return null;
  const labels = labelsFor(language);
  const done = canApprove(deal);
  const saidYes = deal.confirmations[party];

  return (
    <section lang={htmlLang(language)} className={`rounded-xl border-2 bg-white p-4 ${done ? "border-buyer" : "border-ink"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">{done ? `✓ ${labels.dealDone}` : labels.readBack}</h3>
        {!done && (
          <span className={`text-sm ${saidYes ? "font-semibold text-buyer" : "text-muted"}`}>
            {saidYes ? `✓ ${labels.saidYes}` : labels.waitingYes}
          </span>
        )}
      </div>
      {/* The seller has the same terms on the deal card right below. */}
      {party === "buyer" && <p className="mt-1 leading-relaxed">{renderReadBack(deal, language)}</p>}
    </section>
  );
}

/** Takes the seller's talk button's place: nothing is sent without this tap. */
export function ApproveButton({ language, onApprove }: { language: LanguageCode; onApprove: () => void }) {
  return (
    <button
      type="button"
      lang={htmlLang(language)}
      onClick={onApprove}
      className="min-h-16 w-full rounded-xl bg-buyer px-4 py-2 text-lg leading-tight font-semibold text-white ring-4 ring-notice-edge ring-offset-2"
    >
      {labelsFor(language).approve}
      {language !== "en-IN" && <span className="block text-sm font-normal" lang="en">Approve and send quotation</span>}
    </button>
  );
}
