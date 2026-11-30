import { formatINR, formatNumber } from "@/lib/deal/format";
import { renderValue } from "@/lib/deal/lines";
import type { DealState, Price } from "@/lib/deal/types";
import { LABELS } from "@/lib/i18n/labels";
import { fill, SETU_LINES } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";
import { soFar } from "@/lib/so-far";

/** The buyer's summary: only what both sides have heard. Never floors or seller notes. */
export function SoFarCard({ deal, language }: { deal: DealState; language: LanguageCode }) {
  const { lines, creditDays } = soFar(deal);
  if (lines.length === 0 && creditDays === null) return null;
  const labels = LABELS[language];
  const t = SETU_LINES[language];
  // The unit is left out only where it is the same as the quantity beside it.
  const price = (value: Price, unit: string | null | undefined) =>
    value.unit === `per_${unit}` ? formatINR(value.amount) : renderValue({ lineId: "", field: "price" }, value, language);
  const oneProduct = lines.length > 1 && new Set(lines.map((line) => line.label.split(" ")[0])).size === 1;

  return (
    <section aria-label="So far" className="rounded-2xl border border-line bg-surface-2 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-semibold">
          <span lang={language}>{labels.soFar}</span>
          {language !== "en-IN" && <span className="font-normal text-muted"> · So far</span>}
        </h3>
        <span className="text-xs text-muted">Shared with both sides</span>
      </div>
      <dl className="mt-2 space-y-1.5 tabular-nums" lang={language}>
        {lines.map((line) => {
          const both = line.seller && line.buyer;
          const unit = line.quantity?.unit;
          return (
            <div key={line.id} className="flex flex-wrap justify-between gap-x-4">
              <dt>
                {oneProduct ? line.label.split(" ").slice(1).join(" ") : line.label}
                {line.quantity?.unit && ` · ${formatNumber(line.quantity.amount)} ${t.units[line.quantity.unit]}`}
              </dt>
              <dd className="ml-auto text-right">
                {both
                  ? `${labels.you} ${price(line.buyer!, unit)} · ${labels.names.seller} ${price(line.seller!, unit)}`
                  : line.seller
                    ? `${labels.names.seller} ${price(line.seller, unit)}`
                    : line.buyer && `${labels.you} ${price(line.buyer, unit)}`}
              </dd>
            </div>
          );
        })}
        {creditDays !== null && (
          <div className="flex justify-between gap-4">
            <dt>{t.fields.creditDays}</dt>
            <dd>{fill(t.days, { days: formatNumber(creditDays) })}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}
