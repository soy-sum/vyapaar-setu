import { formatINR, formatNumber } from "@/lib/deal/format";
import { lineLabel, renderPacking, renderValue } from "@/lib/deal/lines";
import { catalogueFor, computeTotals, floorBreaches } from "@/lib/deal/pricing";
import { canApprove, priceHistory, TERM_NAMES } from "@/lib/deal/state";
import type { DealField, DealState, FieldValue, LineItem, Party, Price, TermName } from "@/lib/deal/types";
import { LABELS, type Labels } from "@/lib/i18n/labels";
import { SETU_LINES } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";
import { Chip, LockIcon, type ChipTone } from "./Icons";

/** A term's value on its own, next to its name. */
export function termText(term: TermName, value: FieldValue, language: LanguageCode): string {
  // "Freight: buyer" reads better here than "Freight: freight paid by the buyer".
  if (term === "freightPaidBy") return LABELS[language][value as Party];
  return renderValue({ term }, value, language);
}

const TONES = { heard: "heard", needs_clarification: "attention", conflict: "bad", awaiting_confirmation: "neutral", confirmed: "good" } as const;

function statusChip(field: DealField<unknown>, labels: Labels): { tone: ChipTone; text: string } | null {
  return field.status === "empty" ? null : { tone: TONES[field.status], text: labels.status[field.status] };
}

const RANK: ChipTone[] = ["bad", "attention", "heard", "neutral", "good"];

interface LineProps {
  line: LineItem;
  deal: DealState;
  belowFloor: boolean;
  language: LanguageCode;
}

function LineCard({ line, deal, belowFloor, language }: LineProps) {
  const labels = LABELS[language];
  const t = SETU_LINES[language];
  const { asked } = deal;
  const askedHere = Boolean(asked && "lineId" in asked && asked.lineId === line.id);
  const chips = [statusChip(line.price, labels), statusChip(line.quantity, labels)].filter((chip) => chip !== null);
  if (belowFloor && line.price.status !== "confirmed") chips.push({ tone: "attention", text: labels.belowFloor });
  if (askedHere) chips.push({ tone: "attention", text: labels.setuAsked });
  chips.sort((a, b) => RANK.indexOf(a.tone) - RANK.indexOf(b.tone));
  const chip = chips[0];
  const quantity = line.quantity.value;
  const price = line.price.value;
  const packing = quantity && renderPacking(quantity, catalogueFor(line)?.boxKg ?? null, language);
  const older = priceHistory(deal, line.id)
    .map((entry) => (entry.to as Price).amount)
    .filter((amount, index, all) => amount !== price?.amount && all.indexOf(amount) === index);
  const edge = chip?.tone === "bad" ? "border-bad-edge" : chip?.tone === "attention" ? "border-attention-edge" : chip?.tone === "good" ? "border-good-edge" : "border-line";

  return (
    <article className={`rounded-xl border bg-surface px-4 py-3 ${edge}`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-base font-semibold">{lineLabel(line).replace(" ", " · ")}</h3>
        {chip && <Chip tone={chip.tone}>{chip.text}</Chip>}
      </div>
      <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 tabular-nums">
        <span>
          {quantity ? `${formatNumber(quantity.amount)} ${quantity.unit ? t.units[quantity.unit] : "?"}` : <span className="text-faint">{t.fields.quantity}?</span>}
        </span>
        <span className="text-right">
          {older.map((amount) => (
            <s key={amount} className="mr-1.5 text-faint">{formatINR(amount)}</s>
          ))}
          {price ? (
            <>
              <strong>{formatINR(price.amount)}</strong> {price.unit ? t.perUnit[price.unit] : "/ ?"}
            </>
          ) : (
            <span className="text-faint">{labels.noPrice}</span>
          )}
        </span>
      </div>
      {packing && <p className="mt-1 text-[13px] text-muted tabular-nums">{packing}</p>}
    </article>
  );
}

/** Seller only, in the seller's language. */
export function DealCard({ deal, language }: { deal: DealState; language: LanguageCode }) {
  const labels = LABELS[language];
  const { fields, gstExtra } = SETU_LINES[language];
  const totals = computeTotals(deal);
  const breaches = floorBreaches(deal).map(({ line }) => line.id);
  const { asked } = deal;

  return (
    <section aria-label="Deal card" lang={language} className="flex flex-col gap-3 border-line bg-surface-2 p-4 max-lg:border-y lg:min-h-0 lg:border-l">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-bold">
          {labels.dealCard}
          {language !== "en-IN" && <span lang="en" className="text-sm font-normal text-muted"> · Deal card</span>}
        </h2>
        <span className="flex items-center gap-1 text-[13px] text-muted"><LockIcon className="size-4" />{labels.privateNote}</span>
      </div>

      <div className="flex flex-col gap-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        {deal.lines.length === 0 && <p className="text-sm text-muted">{labels.emptyCard}</p>}
        {deal.lines.map((line) => (
          <LineCard key={line.id} line={line} deal={deal} belowFloor={breaches.includes(line.id)} language={language} />
        ))}

        <dl className="rounded-xl border border-line bg-surface px-4 py-1">
          {TERM_NAMES.map((term) => {
            const field = deal.terms[term] as DealField<FieldValue>;
            const wanted = Boolean(asked && "term" in asked && asked.term === term);
            const chip = wanted ? { tone: "attention" as const, text: labels.setuAsked } : statusChip(field, labels);
            return (
              <div key={term} className="flex min-h-10 flex-wrap items-center justify-between gap-x-2 border-b border-line-soft py-1.5 last:border-0">
                <dt className="text-[13px] text-muted">{fields[term]}</dt>
                <dd className="flex flex-wrap items-center justify-end gap-2 text-[15px]">
                  {field.value === null ? (
                    <span className="text-faint">{term === "gst" ? gstExtra.replace("{percent}", "18%") : labels.notAgreed}</span>
                  ) : (
                    termText(term, field.value, language)
                  )}
                  {chip && <Chip tone={chip.tone}>{chip.text}</Chip>}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-line pt-3">
        <span className="text-[13px] text-muted">{canApprove(deal) ? `${labels.subtotal} · ${labels.status.confirmed}` : labels.runningTotal}</span>
        <span className="font-display text-2xl font-bold tabular-nums">{totals ? formatINR(totals.subtotal) : <span className="text-faint">–</span>}</span>
      </div>
    </section>
  );
}
