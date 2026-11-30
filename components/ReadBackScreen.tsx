import type { ReactNode } from "react";
import type { Caption, TranscriptEntry } from "@/lib/call/useCall";
import { formatINR } from "@/lib/deal/format";
import { renderPacking, renderReadBack, renderSum, renderValue } from "@/lib/deal/lines";
import { catalogueFor, computeTotals, lineTotal } from "@/lib/deal/pricing";
import { canApprove, priceHistory } from "@/lib/deal/state";
import type { DealState, Party, Price } from "@/lib/deal/types";
import { seesSellerSide, type Viewer } from "@/lib/demo-login";
import { LABELS } from "@/lib/i18n/labels";
import { SETU_LINES } from "@/lib/i18n/setu-lines";
import { getLanguage, type LanguageCode } from "@/lib/languages";
import { PEOPLE } from "@/lib/people";
import { termText } from "./DealCard";
import { FloorNudge } from "./FloorNudge";
import { Avatar, Chip, PRIMARY, SECONDARY, TickIcon } from "./Icons";

interface Props {
  deal: DealState;
  languages: Record<Party, LanguageCode>;
  viewer: Viewer;
  captions: Record<Party, Caption[]>;
  transcript: TranscriptEntry[];
  confirmedAt: number | null;
  /** Talk button for a side that still has to answer. */
  talk: (party: Party) => ReactNode;
  onApprove: () => void;
  onTranscript: () => void;
  onBack: () => void;
}

export const clock = (at: number) =>
  new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }).format(at).toLowerCase();

export function ReadBackScreen({ deal, languages, viewer, captions, transcript, confirmedAt, talk, onApprove, onTranscript, onBack }: Props) {
  const done = canApprove(deal);
  const totals = computeTotals(deal);
  // The terms are the seller's to send, so they are in the seller's language.
  const language = languages[viewer === "buyer" ? "buyer" : "seller"];
  const labels = LABELS[language];
  const { fields } = SETU_LINES[language];
  const gstMode = deal.terms.gst.value ?? "extra";
  if (!totals) return null;

  return (
    <main className="mx-auto w-full max-w-[980px] flex-1 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-[32px] leading-tight font-bold" lang={language}>
          {labels.readBack}
          {language !== "en-IN" && <span lang="en" className="text-base font-normal text-muted"> · Final terms</span>}
        </h2>
        {done ? (
          <Chip tone="good"><TickIcon className="size-4 animate-tick" /><span lang={language}>{labels.dealDone}</span>{confirmedAt && ` · ${clock(confirmedAt)}`}</Chip>
        ) : (
          <Chip tone="neutral"><span lang={language}>{labels.waitingBoth}</span></Chip>
        )}
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {(["seller", "buyer"] as const).map((party) => {
          const own = languages[party];
          const readBack = renderReadBack(deal, own, party);
          const yes = done || deal.confirmations[party];
          const answer = transcript.findLast((entry) => entry.who === party)?.[party];
          // Anything Setu has said to this side since the read-back.
          const since = captions[party].slice(captions[party].findLastIndex((caption) => caption.text === readBack) + 1);
          const latest = since.findLast((caption) => caption.kind === "setu" && caption.tone !== "info");
          return (
            <section key={party} className="flex flex-col rounded-2xl border border-line bg-surface p-5">
              <h3 className="flex items-center gap-2 text-sm font-medium">
                <Avatar party={party} initial={PEOPLE[party].initial} size="size-8" />
                Setu read to {PEOPLE[party].name} · <span lang={own}>{getLanguage(own).native}</span>
              </h3>
              <p lang={own} className="mt-3 text-[17px] leading-relaxed">{readBack}</p>
              {party === "seller" && seesSellerSide(viewer) && <div className="mt-3"><FloorNudge deal={deal} language={own} /></div>}
              {latest && !yes && (
                <p lang={own} className="mt-3 rounded-xl border border-attention-edge bg-attention px-4 py-2 text-attention-strong">{latest.text}</p>
              )}
              <div className="mt-auto pt-4">
                {yes ? (
                  <p className="flex items-center gap-2 rounded-xl border border-good-edge bg-good px-4 py-2.5 text-good-ink">
                    <TickIcon className="size-5 animate-tick" />
                    <span>{PEOPLE[party].name}: {answer ? <span lang={own}>“{answer}”</span> : "confirmed"}</span>
                  </p>
                ) : (
                  <p className="rounded-xl border border-line bg-neutral px-4 py-2.5 text-muted">Waiting for {PEOPLE[party].name}&apos;s yes</p>
                )}
                {!done && <div className="mt-3">{talk(party)}</div>}
              </div>
            </section>
          );
        })}
      </div>

      <section aria-label="Terms" lang={language} className={`mt-4 overflow-hidden rounded-2xl border bg-surface ${done ? "border-good-edge" : "border-line"}`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[38rem] text-left tabular-nums">
            <thead className="bg-surface-2 text-[13px] text-muted">
              <tr>
                {[fields.product, fields.size, fields.quantity, fields.price, labels.amount, labels.statusTitle].map((heading, index) => (
                  <th key={heading} scope="col" className={`px-5 py-2.5 font-medium ${index > 1 && index < 5 ? "text-right" : ""}`}>{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {deal.lines.map((line) => {
                const price = line.price.value!;
                const quantity = line.quantity.value!;
                const boxKg = catalogueFor(line)?.boxKg ?? null;
                const packing = renderPacking(quantity, boxKg, language);
                const older = priceHistory(deal, line.id)
                  .map((entry) => (entry.to as Price).amount)
                  .filter((amount, index, all) => amount !== price.amount && all.indexOf(amount) === index);
                return (
                  <tr key={line.id} className="border-t border-line-soft">
                    <td className="px-5 py-3 font-semibold">{line.product}</td>
                    <td className="px-5 py-3 whitespace-nowrap">{line.sizeMm} mm</td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">{renderValue({ lineId: line.id, field: "quantity" }, quantity, language)}</td>
                    <td className="px-5 py-3 text-right">
                      {older.map((amount) => <s key={amount} className="mr-1.5 text-faint">{formatINR(amount)}</s>)}
                      <strong>{renderValue({ lineId: line.id, field: "price" }, price, language)}</strong>
                    </td>
                    <td className="px-5 py-3 text-right">
                      {formatINR(lineTotal(line)!)}
                      <span className="block text-[13px] whitespace-nowrap text-muted">{renderSum(quantity, price, boxKg, language)}</span>
                      {packing && <span className="block text-[13px] whitespace-nowrap text-muted">{packing}</span>}
                    </td>
                    <td className="px-5 py-3">{done ? <Chip tone="good">{labels.status.confirmed}</Chip> : <Chip tone="neutral">{labels.status.awaiting_confirmation}</Chip>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="grid gap-x-12 border-t border-line bg-surface-2 px-5 py-4 text-[15px] tabular-nums sm:grid-cols-2">
          <dl className="space-y-1.5">
            <div className="flex justify-between gap-4"><dt className="text-muted">{fields.creditDays}</dt><dd>{termText("creditDays", deal.terms.creditDays.value!, language)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted">{fields.freightPaidBy}</dt><dd>{termText("freightPaidBy", deal.terms.freightPaidBy.value!, language)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted">{fields.deliveryDays}</dt><dd>{termText("deliveryDays", deal.terms.deliveryDays.value!, language)}</dd></div>
          </dl>
          <dl className="space-y-1.5 max-sm:mt-3">
            <div className="flex justify-between gap-4"><dt className="text-muted">{labels.subtotal}</dt><dd>{formatINR(totals.subtotal)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted">{gstMode === "inclusive" ? labels.gstIncluded : labels.gst}</dt><dd>{formatINR(totals.gst)}</dd></div>
            <div className="flex items-baseline justify-between gap-4"><dt className="font-semibold">{labels.total}</dt><dd className="font-display text-[26px] font-bold">{formatINR(totals.total)}</dd></div>
          </dl>
        </div>
      </section>

      <div lang={language} className="mt-5 flex flex-wrap justify-end gap-3">
        <button type="button" onClick={onBack} className="min-h-11 px-3 text-muted underline">{labels.backToCall}</button>
        <button type="button" onClick={onTranscript} className={SECONDARY}>{labels.transcript}</button>
        {done && (seesSellerSide(viewer)
          ? <button type="button" onClick={onApprove} className={PRIMARY}>{labels.makeQuotation}</button>
          : <span className="self-center text-muted">{labels.waitingQuotation}</span>)}
      </div>
    </main>
  );
}
