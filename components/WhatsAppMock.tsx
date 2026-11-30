"use client";

import { useEffect, useRef, useState } from "react";
import type { TranscriptEntry } from "@/lib/call/useCall";
import { formatINR } from "@/lib/deal/format";
import { LABELS } from "@/lib/i18n/labels";
import { renderTerm, renderValue } from "@/lib/deal/lines";
import { BUYER_NAME, SELLER_NAME, type Quotation } from "@/lib/deal/quotation";
import type { Party } from "@/lib/deal/types";
import { fill } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";

interface Props {
  quotation: Quotation;
  transcript: TranscriptEntry[];
  languages: Record<Party, LanguageCode>;
  onClose: () => void;
}

// Latin digits everywhere, so both sides read the same figures.
function dateParts(at: number, language: LanguageCode) {
  const locale = `${language}-u-nu-latn`;
  return {
    date: new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" }).format(at),
    time: new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(at),
  };
}

function QuotationBubble({ quotation, language, sent, onTranscript }: {
  quotation: Quotation;
  language: LanguageCode;
  sent: boolean;
  onTranscript: () => void;
}) {
  const labels = LABELS[language];
  const { date, time } = dateParts(quotation.confirmedAt, language);
  const row = "flex justify-between gap-3 py-0.5";

  return (
    <article lang={language} className={`w-[94%] rounded-xl p-3 text-sm shadow-sm ${sent ? "ml-auto bg-[#d9fdd3]" : "mr-auto bg-white"}`}>
      <p className="font-semibold text-[#0b6b57]">{SELLER_NAME}</p>
      <div className="mt-1 flex flex-wrap justify-between gap-x-3">
        <h3 className="text-base font-semibold">{labels.quotation} {quotation.number}</h3>
        <span>{date}</span>
      </div>
      <p className="mt-1">{labels.seller}: {SELLER_NAME}</p>
      <p>{labels.buyer}: {BUYER_NAME}</p>

      <ul className="my-2 divide-y divide-ink/15 border-y border-ink/15">
        {quotation.lines.map((line) => (
          <li key={line.label} className="py-1.5">
            <div className="flex justify-between gap-3 font-semibold">
              <span>{line.label}</span>
              <span className="tabular-nums">{formatINR(line.amount)}</span>
            </div>
            <div className="tabular-nums">
              {renderValue({ lineId: "", field: "quantity" }, line.quantity, language)} × {renderValue({ lineId: "", field: "price" }, line.price, language)}
            </div>
          </li>
        ))}
      </ul>

      <dl className="tabular-nums">
        <div className={row}><dt>{labels.subtotal}</dt><dd>{formatINR(quotation.subtotal)}</dd></div>
        <div className={row}><dt>{quotation.gstMode === "inclusive" ? labels.gstIncluded : labels.gst}</dt><dd>{formatINR(quotation.gst)}</dd></div>
        <div className={`${row} text-base font-semibold`}><dt>{labels.total}</dt><dd>{formatINR(quotation.total)}</dd></div>
      </dl>

      <ul className="mt-2 border-t border-ink/15 pt-2">
        <li>{renderTerm("creditDays", quotation.creditDays, language)}</li>
        <li>{renderTerm("freightPaidBy", quotation.freightPaidBy, language)}</li>
        <li>{renderTerm("deliveryDays", quotation.deliveryDays, language)}</li>
      </ul>

      <p className="mt-2 text-xs text-muted">{fill(labels.confirmedAt, { time })}</p>
      <div className="mt-1 flex items-end justify-between gap-3">
        <button type="button" onClick={onTranscript} className="text-left font-semibold text-[#075e54] underline">{labels.transcript}</button>
        <span className="shrink-0 text-xs text-muted">{time}{sent && " ✓✓"}</span>
      </div>
    </article>
  );
}

const WHO = { seller: "Seller", buyer: "Buyer", setu: "Setu" } as const;

function Transcript({ entries, languages, onClose }: Pick<Props, "languages" | "onClose"> & { entries: TranscriptEntry[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  return (
    <dialog ref={dialog} onClose={(event) => { event.stopPropagation(); onClose(); }} aria-labelledby="transcript-title" className="m-auto max-h-[85dvh] w-[min(48rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl p-6 text-ink backdrop:bg-ink/60">
      <div className="flex items-center justify-between gap-4">
        <h2 id="transcript-title" className="text-xl font-semibold">Call transcript</h2>
        <button type="button" onClick={() => dialog.current?.close()} className="rounded-lg border border-line px-4 py-2 font-semibold">Close</button>
      </div>
      <ol className="mt-4 divide-y divide-line">
        {entries.map((entry) => (
          <li key={entry.id} className="grid gap-x-4 gap-y-1 py-2 sm:grid-cols-[4rem_1fr_1fr]">
            <span className={`text-sm font-semibold ${entry.who === "seller" ? "text-seller" : entry.who === "buyer" ? "text-buyer" : "text-muted"}`}>{WHO[entry.who]}</span>
            <p lang={languages.seller}>{entry.seller}</p>
            <p lang={languages.buyer}>{entry.buyer}</p>
          </li>
        ))}
      </ol>
    </dialog>
  );
}

export function WhatsAppMock({ quotation, transcript, languages, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [showTranscript, setShowTranscript] = useState(false);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  return (
    <>
      <dialog ref={dialog} onClose={onClose} aria-labelledby="quotation-title" className="m-0 h-dvh max-h-none w-dvw max-w-none overflow-y-auto bg-ink p-4 text-ink sm:p-6">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 text-white">
          <div>
            <h2 id="quotation-title" className="text-xl font-semibold">Quotation ready in both languages</h2>
            <p className="text-sm text-white/75">WhatsApp preview. No real message was sent.</p>
          </div>
          <button type="button" onClick={() => dialog.current?.close()} className="rounded-lg border border-white/50 px-4 py-2 font-semibold">Back to call</button>
        </div>
        <div className="mx-auto mt-4 grid max-w-5xl gap-6 md:grid-cols-2">
          {(["seller", "buyer"] as const).map((party) => (
            <figure key={party} className="mx-auto w-full max-w-md">
              <figcaption className="mb-2 text-center text-sm text-white/85">{party === "seller" ? "Seller's phone" : "Buyer's phone"}</figcaption>
              <div className="overflow-hidden rounded-[2rem] border-8 border-black bg-[#efe7dd]">
                <div className="flex items-center gap-3 bg-[#075e54] px-4 py-3 text-white">
                  <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-full bg-white/25 font-semibold">
                    {(party === "seller" ? BUYER_NAME : SELLER_NAME)[0]}
                  </span>
                  <span className="font-semibold">{party === "seller" ? BUYER_NAME : SELLER_NAME}</span>
                </div>
                <div className="p-3 pb-6">
                  <QuotationBubble quotation={quotation} language={languages[party]} sent={party === "seller"} onTranscript={() => setShowTranscript(true)} />
                </div>
              </div>
            </figure>
          ))}
        </div>
      </dialog>
      {showTranscript && <Transcript entries={transcript} languages={languages} onClose={() => setShowTranscript(false)} />}
    </>
  );
}
