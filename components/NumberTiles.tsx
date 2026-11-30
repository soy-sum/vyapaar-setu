import { lineLabel, renderTerm, renderValue } from "@/lib/deal/lines";
import type { BuyerOffer } from "@/lib/deal/offers";
import type { Extraction, Price } from "@/lib/deal/types";
import { LABELS } from "@/lib/i18n/labels";
import { fill } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";
import { LockIcon, PRIMARY, SECONDARY } from "./Icons";

/** What was understood from a turn, one line per product or term. */
function understood({ items, terms }: Extraction, language: LanguageCode): string[] {
  return [
    ...items.flatMap((item) => {
      const numbers = [
        item.quantity === null ? null : renderValue({ lineId: "", field: "quantity" }, { amount: item.quantity, unit: item.quantity_unit }, language),
        item.price === null ? null : renderValue({ lineId: "", field: "price" }, { amount: item.price, unit: item.price_unit }, language),
      ].filter((part) => part !== null);
      if (numbers.length === 0) return [];
      const label = [item.product_code, item.size_mm && `${item.size_mm} mm`].filter(Boolean).join(" ");
      return [[label, ...numbers].filter(Boolean).join(" · ")];
    }),
    ...(terms.credit_days === null ? [] : [renderTerm("creditDays", terms.credit_days, language)]),
    ...(terms.delivery_days === null ? [] : [renderTerm("deliveryDays", terms.delivery_days, language)]),
    ...(terms.freight_paid_by === null ? [] : [renderTerm("freightPaidBy", terms.freight_paid_by, language)]),
  ];
}

/** The speaker's own numbers. Until confirmed, the other side hears nothing and the card does not change. */
export function NumberCheckTile({ extraction, language, onAnswer }: { extraction: Extraction; language: LanguageCode; onAnswer: (right: boolean) => void }) {
  const labels = LABELS[language];
  return (
    <div role="alert" lang={language} className="rounded-xl border-2 border-ink bg-surface px-4 py-3">
      <p className="text-sm text-muted">{labels.checkTitle}</p>
      {understood(extraction, language).map((line) => (
        <p key={line} className="text-lg font-semibold tabular-nums">{line}</p>
      ))}
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button type="button" onClick={() => onAnswer(true)} className={`${PRIMARY} flex-1`}>{labels.confirmNumbers}</button>
        <button type="button" onClick={() => onAnswer(false)} className={`${SECONDARY} flex-1`}>{labels.sayAgain}</button>
      </div>
    </div>
  );
}

interface OfferProps {
  offer: BuyerOffer;
  language: LanguageCode;
  busy: boolean;
  /** Left out in the scripted sample, where the next line is already decided. */
  onAccept?: () => void;
  onReply?: () => void;
}

/** Seller's side only. The floor is never offered as a counter price: saying it would reveal it. */
export function OfferTile({ offer, language, busy, onAccept, onReply }: OfferProps) {
  const labels = LABELS[language];
  const text = (price: Price) => renderValue({ lineId: "", field: "price" }, price, language);
  return (
    <div role="alert" lang={language} className={`rounded-xl border px-4 py-3 ${offer.floor ? "border-attention-edge bg-attention text-attention-ink" : "border-line bg-surface"}`}>
      <p className="text-base font-semibold tabular-nums">
        {lineLabel(offer.line)} · {fill(labels.offerProposes, { name: labels.names.buyer, price: text(offer.price) })}
      </p>
      {offer.sellerPrice && <p className="text-sm tabular-nums">{fill(labels.offerYouSaid, { price: text(offer.sellerPrice) })}</p>}
      {offer.floor && <p className="mt-1 font-semibold text-attention-strong tabular-nums">{fill(labels.offerFloor, { floor: text(offer.floor) })}</p>}
      <p className="mt-1 flex items-center gap-1 text-[13px]"><LockIcon className="size-4" />{labels.privateNote}</p>
      {onAccept && (
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button type="button" onClick={onAccept} disabled={busy} className={`${PRIMARY} flex-1 disabled:opacity-50`}>{fill(labels.acceptPrice, { price: text(offer.price) })}</button>
          <button type="button" onClick={onReply} className={`${SECONDARY} flex-1`}>{labels.replyByVoice}</button>
        </div>
      )}
    </div>
  );
}
