import { formatINR } from "@/lib/deal/format";
import { renderTerm, renderValue } from "@/lib/deal/lines";
import { BUYER_NAME, SELLER_NAME, type Quotation } from "@/lib/deal/quotation";
import type { Party } from "@/lib/deal/types";
import { LABELS } from "@/lib/i18n/labels";
import { fill } from "@/lib/i18n/setu-lines";
import { getLanguage, type LanguageCode } from "@/lib/languages";
import { PEOPLE } from "@/lib/people";
import { Avatar, Chip, FileIcon, SECONDARY, TickIcon } from "./Icons";
import { clock } from "./ReadBackScreen";

interface Props {
  quotation: Quotation;
  languages: Record<Party, LanguageCode>;
  sentAt: number;
  onTranscript: () => void;
  onNewDeal: () => void;
}

function Bubble({ quotation, language, own, sentAt, onTranscript }: { quotation: Quotation; language: LanguageCode; own: boolean; sentAt: number; onTranscript: () => void }) {
  const labels = LABELS[language];
  // Latin digits everywhere, so both sides read the same figures.
  const date = new Intl.DateTimeFormat(`${language}-u-nu-latn`, { day: "numeric", month: "long", year: "numeric" }).format(quotation.confirmedAt);
  const row = "flex justify-between gap-3";
  return (
    <article lang={language} className={`rounded-2xl border border-line p-4 text-[15px] leading-snug ${own ? "ml-5 rounded-br bg-seller-tint" : "mr-5 rounded-bl bg-surface"}`}>
      <h3 className="font-display text-base font-bold">{labels.quotation} {quotation.number} · {date}</h3>
      <p className="mt-1 text-[13px] text-muted">{labels.seller}: {SELLER_NAME}</p>
      <p className="text-[13px] text-muted">{labels.buyer}: {BUYER_NAME}</p>
      <ul className="mt-3 space-y-2 border-y border-line py-2.5 tabular-nums">
        {quotation.lines.map((line) => (
          <li key={line.label}>
            <div className={`${row} font-semibold`}><span>{line.label}</span><span>{formatINR(line.amount)}</span></div>
            <div className="text-muted">
              {renderValue({ lineId: "", field: "quantity" }, line.quantity, language)} × {renderValue({ lineId: "", field: "price" }, line.price, language)}
            </div>
          </li>
        ))}
      </ul>
      <dl className="mt-2.5 space-y-1 tabular-nums">
        <div className={row}><dt>{labels.subtotal}</dt><dd>{formatINR(quotation.subtotal)}</dd></div>
        <div className={row}><dt>{quotation.gstMode === "inclusive" ? labels.gstIncluded : labels.gst}</dt><dd>{formatINR(quotation.gst)}</dd></div>
        <div className={`${row} items-baseline font-bold`}><dt>{labels.total}</dt><dd className="font-display text-2xl">{formatINR(quotation.total)}</dd></div>
      </dl>
      <p className="mt-2.5">
        {renderTerm("creditDays", quotation.creditDays, language)} · {renderTerm("freightPaidBy", quotation.freightPaidBy, language)} · {renderTerm("deliveryDays", quotation.deliveryDays, language)}
      </p>
      <p className="mt-1.5 text-[13px] text-muted">{fill(labels.confirmedAt, { time: new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(quotation.confirmedAt) })}</p>
      <p className="mt-3 flex items-center gap-2 rounded-[10px] border border-line bg-surface px-3 py-2 text-[13px]"><FileIcon />Quotation_{quotation.number}.pdf</p>
      <div className="mt-2 flex items-end justify-between gap-3">
        <button type="button" onClick={onTranscript} className="min-h-11 text-left text-sm font-semibold text-seller underline">{labels.transcript}</button>
        <span className="flex shrink-0 items-center gap-1 text-[13px] text-muted" lang="en">{clock(sentAt)}{own && <TickIcon className="size-4" />}</span>
      </div>
    </article>
  );
}

export function QuotationScreen({ quotation, languages, sentAt, onTranscript, onNewDeal }: Props) {
  return (
    <main className="mx-auto w-full max-w-[980px] flex-1 px-4 py-8 text-center sm:px-6">
      <Chip tone="good"><TickIcon className="size-4 animate-tick" />Sent on WhatsApp · {clock(sentAt)}</Chip>
      <h2 className="mt-4 font-display text-[32px] leading-tight font-bold">The deal wrote itself. In both languages.</h2>
      <p className="mt-2 text-[13px] text-muted">A preview of the WhatsApp message. Nothing was really sent.</p>
      <div className="mx-auto mt-6 grid max-w-[820px] gap-8 text-left md:grid-cols-2">
        {(["seller", "buyer"] as const).map((party) => {
          const peer = PEOPLE[party === "seller" ? "buyer" : "seller"];
          return (
            <figure key={party} className="mx-auto w-full max-w-[380px]">
              <div className="overflow-hidden rounded-[36px] border-8 border-ink bg-line-soft">
                <div className={`flex items-center gap-3 px-4 py-3 text-white ${party === "seller" ? "bg-seller" : "bg-buyer"}`}>
                  <Avatar party={party === "seller" ? "buyer" : "seller"} initial={peer.initial} size="size-9" />
                  <div className="leading-tight"><p className="font-semibold">{peer.business}</p><p className="text-[13px] text-white/85">{peer.city}</p></div>
                </div>
                <div className="px-3 pt-10 pb-5">
                  <Bubble quotation={quotation} language={languages[party]} own={party === "seller"} sentAt={sentAt} onTranscript={onTranscript} />
                </div>
              </div>
              <figcaption className="mt-3 text-center text-sm font-medium">{PEOPLE[party].name}&apos;s phone <span className="font-normal text-muted">· <span lang={languages[party]}>{getLanguage(languages[party]).native}</span></span></figcaption>
            </figure>
          );
        })}
      </div>
      <button type="button" onClick={onNewDeal} className={`${SECONDARY} mt-8 border-seller text-seller`}>Start a new deal</button>
    </main>
  );
}
