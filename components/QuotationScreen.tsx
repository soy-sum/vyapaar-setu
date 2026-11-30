import type { Viewer } from "@/lib/demo-login";
import { formatINR } from "@/lib/deal/format";
import { renderPacking, renderSum, renderTerm } from "@/lib/deal/lines";
import { BUYER_NAME, SELLER_NAME, type Quotation } from "@/lib/deal/quotation";
import type { Party } from "@/lib/deal/types";
import { LABELS } from "@/lib/i18n/labels";
import { fill } from "@/lib/i18n/setu-lines";
import { getLanguage, type LanguageCode } from "@/lib/languages";
import { PEOPLE } from "@/lib/people";
import { Avatar, Chip, FileIcon, PRIMARY, SECONDARY, TickIcon } from "./Icons";
import { clock } from "./ReadBackScreen";

/** A quotation the seller has made. The buyer sees nothing until it is sent. */
export interface Offer {
  data: Quotation;
  sentAt: number | null;
  acceptedAt: number | null;
}

interface Props {
  offer: Offer;
  languages: Record<Party, LanguageCode>;
  viewer: Viewer;
  onSend: () => void;
  onAccept: () => void;
  onChange: () => void;
  onTranscript: () => void;
  onNewDeal: () => void;
}

const ROW = "flex justify-between gap-3";

function Bubble({ offer, language, own, onTranscript }: { offer: Offer; language: LanguageCode; own: boolean; onTranscript: () => void }) {
  const quotation = offer.data;
  const labels = LABELS[language];
  // Latin digits everywhere, so both sides read the same figures.
  const date = new Intl.DateTimeFormat(`${language}-u-nu-latn`, { day: "numeric", month: "long", year: "numeric" }).format(quotation.confirmedAt);
  return (
    <article lang={language} className={`rounded-2xl border border-line p-4 text-[15px] leading-snug ${own ? "ml-5 rounded-br bg-seller-tint" : "mr-5 rounded-bl bg-surface"}`}>
      <h3 className="font-display text-base font-bold">{labels.quotation} {quotation.number} · {date}</h3>
      <p className="mt-1 text-[13px] text-muted">{labels.seller}: {SELLER_NAME}</p>
      <p className="text-[13px] text-muted">{labels.buyer}: {BUYER_NAME}</p>
      <ul className="mt-3 space-y-2 border-y border-line py-2.5 tabular-nums">
        {quotation.lines.map((line) => {
          const packing = renderPacking(line.quantity, line.boxKg, language);
          return (
            <li key={line.label}>
              <div className={`${ROW} font-semibold`}><span>{line.label}</span><span>{formatINR(line.amount)}</span></div>
              <div className="text-muted">{renderSum(line.quantity, line.price, line.boxKg, language)}</div>
              {packing && <div className="text-[13px] text-muted">{packing}</div>}
            </li>
          );
        })}
      </ul>
      <dl className="mt-2.5 space-y-1 tabular-nums">
        <div className={ROW}><dt>{labels.subtotal}</dt><dd>{formatINR(quotation.subtotal)}</dd></div>
        <div className={ROW}><dt>{quotation.gstMode === "inclusive" ? labels.gstIncluded : labels.gst}</dt><dd>{formatINR(quotation.gst)}</dd></div>
        <div className={`${ROW} items-baseline font-bold`}><dt>{labels.total}</dt><dd className="font-display text-2xl">{formatINR(quotation.total)}</dd></div>
      </dl>
      <p className="mt-2.5">
        {renderTerm("creditDays", quotation.creditDays, language)} · {renderTerm("freightPaidBy", quotation.freightPaidBy, language)} · {renderTerm("deliveryDays", quotation.deliveryDays, language)}
      </p>
      <p className="mt-1.5 text-[13px] text-muted">{fill(labels.confirmedAt, { time: new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(quotation.confirmedAt) })}</p>
      <p className="mt-3 flex items-center gap-2 rounded-[10px] border border-line bg-surface px-3 py-2 text-[13px]"><FileIcon />Quotation_{quotation.number}.pdf</p>
      <div className="mt-2 flex items-end justify-between gap-3">
        <button type="button" onClick={onTranscript} className="min-h-11 text-left text-sm font-semibold text-seller underline">{labels.transcript}</button>
        {offer.sentAt !== null && (
          <span className="flex shrink-0 items-center gap-1 text-[13px] text-muted" lang="en">{clock(offer.sentAt)}{own && <TickIcon className="size-4" />}</span>
        )}
      </div>
    </article>
  );
}

/** What each person can do with the quotation, above the message so it is seen without scrolling. */
function Answer({ party, offer, language, onSend, onAccept, onChange }: Pick<Props, "offer" | "onSend" | "onAccept" | "onChange"> & { party: Party; language: LanguageCode }) {
  const labels = LABELS[language];
  if (offer.acceptedAt !== null) {
    return <p className="text-center"><Chip tone="good"><TickIcon className="size-4 animate-tick" />{party === "buyer" ? labels.youAccepted : labels.buyerAccepted} · {clock(offer.acceptedAt)}</Chip></p>;
  }
  if (party === "seller") {
    return offer.sentAt === null ? (
      <div className="space-y-2 text-center">
        <p><Chip tone="neutral">{labels.draft}</Chip></p>
        <button type="button" onClick={onSend} className={`${PRIMARY} w-full`}>{labels.sendToBuyer}</button>
      </div>
    ) : (
      <p className="text-center"><Chip tone="neutral">{labels.sent} · {labels.waitingBuyer}</Chip></p>
    );
  }
  if (offer.sentAt === null) return null;
  return (
    <div className="space-y-2">
      <button type="button" onClick={onAccept} className="min-h-11 w-full rounded-[10px] bg-buyer px-5 py-2.5 font-semibold text-white hover:brightness-90">{labels.accept}</button>
      <button type="button" onClick={onChange} className={`${SECONDARY} w-full`}>{labels.askChange}</button>
    </div>
  );
}

function headline(offer: Offer): string {
  if (offer.acceptedAt !== null) return "The deal wrote itself. In both languages.";
  return offer.sentAt === null ? "The call is over. Check the quotation, then send it." : "Sent. Now it is the buyer's turn.";
}

export function QuotationScreen({ offer, languages, viewer, onTranscript, onNewDeal, ...actions }: Props) {
  const shown = viewer === "both" ? (["seller", "buyer"] as const) : [viewer];
  return (
    <main className="mx-auto w-full max-w-[980px] flex-1 px-4 py-6 text-center sm:px-6">
      <h2 className="font-display text-[32px] leading-tight font-bold">{headline(offer)}</h2>
      <p className="mt-2 text-[13px] text-muted">A preview of the WhatsApp message. Nothing is really sent.</p>
      <div className={`mx-auto mt-6 grid max-w-[820px] gap-8 text-left ${shown.length > 1 ? "md:grid-cols-2" : ""}`}>
        {shown.map((party) => {
          const peer = PEOPLE[party === "seller" ? "buyer" : "seller"];
          const language = languages[party];
          return (
            <figure key={party} className="mx-auto flex w-full max-w-[380px] flex-col">
              <div className="flex flex-1 flex-col overflow-hidden rounded-[36px] border-8 border-ink bg-line-soft">
                <div className={`flex items-center gap-3 px-4 py-3 text-white ${party === "seller" ? "bg-seller" : "bg-buyer"}`}>
                  <Avatar party={party === "seller" ? "buyer" : "seller"} initial={peer.initial} size="size-9" />
                  <div className="leading-tight"><p className="font-semibold">{peer.business}</p><p className="text-[13px] text-white/85">{peer.city}</p></div>
                </div>
                <div lang={language} className="flex flex-1 flex-col gap-4 px-3 pt-4 pb-5">
                  <div aria-live="polite"><Answer party={party} offer={offer} language={language} {...actions} /></div>
                  {party === "seller" || offer.sentAt !== null ? (
                    <Bubble offer={offer} language={language} own={party === "seller"} onTranscript={onTranscript} />
                  ) : (
                    <p className="m-auto py-24 text-center text-muted">{LABELS[language].waitingQuotation}</p>
                  )}
                </div>
              </div>
              <figcaption className="mt-3 text-center text-sm font-medium">{PEOPLE[party].name}&apos;s phone <span className="font-normal text-muted">· <span lang={language}>{getLanguage(language).native}</span></span></figcaption>
            </figure>
          );
        })}
      </div>
      <button type="button" onClick={onNewDeal} className={`${SECONDARY} mt-8 border-seller text-seller`}>Start a new deal</button>
    </main>
  );
}
