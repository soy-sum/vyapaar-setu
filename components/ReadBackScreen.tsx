import type { ReactNode } from "react";
import type { Caption, TranscriptEntry } from "@/lib/call/useCall";
import { formatINR, formatNumber } from "@/lib/deal/format";
import { renderReadBack } from "@/lib/deal/lines";
import { computeTotals, lineTotal } from "@/lib/deal/pricing";
import { canApprove, priceHistory } from "@/lib/deal/state";
import type { DealState, Party, Price } from "@/lib/deal/types";
import { getLanguage, type LanguageCode } from "@/lib/languages";
import { PEOPLE } from "@/lib/people";
import { FloorNudge } from "./FloorNudge";
import { Avatar, Chip, PRIMARY, SECONDARY, TickIcon } from "./Icons";

interface Props {
  deal: DealState;
  languages: Record<Party, LanguageCode>;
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

export function ReadBackScreen({ deal, languages, captions, transcript, confirmedAt, talk, onApprove, onTranscript, onBack }: Props) {
  const done = canApprove(deal);
  const totals = computeTotals(deal);
  if (!totals) return null;

  return (
    <main className="mx-auto w-full max-w-[980px] flex-1 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-[32px] leading-tight font-bold">Final terms</h2>
        {done ? (
          <Chip tone="good"><TickIcon className="size-4 animate-tick" />Confirmed by both{confirmedAt && ` · ${clock(confirmedAt)}`}</Chip>
        ) : (
          <Chip tone="neutral">Waiting for both to confirm</Chip>
        )}
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {(["seller", "buyer"] as const).map((party) => {
          const language = languages[party];
          const readBack = renderReadBack(deal, language, party);
          const yes = done || deal.confirmations[party];
          const answer = transcript.findLast((entry) => entry.who === party)?.[party];
          // Anything Setu has said to this side since the read-back.
          const since = captions[party].slice(captions[party].findLastIndex((caption) => caption.text === readBack) + 1);
          const latest = since.findLast((caption) => caption.kind === "setu" && caption.tone !== "info");
          return (
            <section key={party} className="flex flex-col rounded-2xl border border-line bg-surface p-5">
              <h3 className="flex items-center gap-2 text-sm font-medium">
                <Avatar party={party} initial={PEOPLE[party].initial} size="size-8" />
                Setu read to {PEOPLE[party].name} · <span lang={language}>{getLanguage(language).native}</span>
              </h3>
              <p lang={language} className="mt-3 text-[17px] leading-relaxed">{readBack}</p>
              {party === "seller" && <div className="mt-3"><FloorNudge deal={deal} language={language} /></div>}
              {latest && !yes && (
                <p lang={language} className="mt-3 rounded-xl border border-attention-edge bg-attention px-4 py-2 text-attention-strong">{latest.text}</p>
              )}
              <div className="mt-auto pt-4">
                {yes ? (
                  <p className="flex items-center gap-2 rounded-xl border border-good-edge bg-good px-4 py-2.5 text-good-ink">
                    <TickIcon className="size-5 animate-tick" />
                    <span>{PEOPLE[party].name}: {answer ? <span lang={language}>“{answer}”</span> : "confirmed"}</span>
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

      <section aria-label="Terms" className={`mt-4 overflow-hidden rounded-2xl border bg-surface ${done ? "border-good-edge" : "border-line"}`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[38rem] text-left tabular-nums">
            <thead className="bg-surface-2 text-[13px] text-muted">
              <tr>
                {["Product", "Size", "Qty", "Rate", "Amount", "Status"].map((heading, index) => (
                  <th key={heading} scope="col" className={`px-5 py-2.5 font-medium ${index > 1 && index < 5 ? "text-right" : ""}`}>{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {deal.lines.map((line) => {
                const price = line.price.value!;
                const older = priceHistory(deal, line.id)
                  .map((entry) => (entry.to as Price).amount)
                  .filter((amount, index, all) => amount !== price.amount && all.indexOf(amount) === index);
                return (
                  <tr key={line.id} className="border-t border-line-soft">
                    <td className="px-5 py-3 font-semibold">{line.product}</td>
                    <td className="px-5 py-3">{line.sizeMm} mm</td>
                    <td className="px-5 py-3 text-right">{formatNumber(line.quantity.value!.amount)} {line.quantity.value!.unit}</td>
                    <td className="px-5 py-3 text-right">
                      {older.map((amount) => <s key={amount} className="mr-1.5 text-faint">{formatINR(amount)}</s>)}
                      <strong>{formatINR(price.amount)}</strong> / {price.unit!.slice(4)}
                    </td>
                    <td className="px-5 py-3 text-right">{formatINR(lineTotal(line)!)}</td>
                    <td className="px-5 py-3">{done ? <Chip tone="good">confirmed</Chip> : <Chip tone="neutral">to confirm</Chip>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="grid gap-x-12 border-t border-line bg-surface-2 px-5 py-4 text-[15px] tabular-nums sm:grid-cols-2">
          <dl className="space-y-1.5">
            <div className="flex justify-between gap-4"><dt className="text-muted">Credit</dt><dd>{formatNumber(deal.terms.creditDays.value!)} days</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted">Freight</dt><dd>Paid by {deal.terms.freightPaidBy.value}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted">Delivery</dt><dd>Within {formatNumber(deal.terms.deliveryDays.value!)} days</dd></div>
          </dl>
          <dl className="space-y-1.5 max-sm:mt-3">
            <div className="flex justify-between gap-4"><dt className="text-muted">Subtotal</dt><dd>{formatINR(totals.subtotal)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted">GST 18%{deal.terms.gst.value === "inclusive" && " (included)"}</dt><dd>{formatINR(totals.gst)}</dd></div>
            <div className="flex items-baseline justify-between gap-4"><dt className="font-semibold">Grand total</dt><dd className="font-display text-[26px] font-bold">{formatINR(totals.total)}</dd></div>
          </dl>
        </div>
      </section>

      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <button type="button" onClick={onBack} className="min-h-11 px-3 text-muted underline">Back to conversation</button>
        <button type="button" onClick={onTranscript} className={SECONDARY}>View transcript</button>
        {done && <button type="button" onClick={onApprove} className={PRIMARY}>Approve &amp; send quotation</button>}
      </div>
    </main>
  );
}
