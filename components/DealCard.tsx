import { formatINR } from "@/lib/deal/format";
import { LABELS } from "@/lib/i18n/labels";
import { lineLabel, renderValue } from "@/lib/deal/lines";
import { computeTotals, lineTotal } from "@/lib/deal/pricing";
import { priceHistory, TERM_NAMES } from "@/lib/deal/state";
import type { DealField, DealState, FieldRef, FieldStatus, FieldValue, Price } from "@/lib/deal/types";
import { SETU_LINES } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";

const TONES: Record<FieldStatus, string> = {
  empty: "",
  heard: "bg-seller-soft text-seller",
  needs_clarification: "bg-notice text-notice-ink",
  conflict: "bg-alert text-alert-ink",
  awaiting_confirmation: "bg-page text-muted",
  confirmed: "bg-buyer-soft text-buyer",
};

const EDGES: Partial<Record<FieldStatus, string>> = {
  needs_clarification: "ring-2 ring-notice-edge",
  conflict: "ring-2 ring-alert-ink",
};

function Field({ label, refTo, field, language, asked = false }: {
  label: string;
  refTo: FieldRef;
  field: DealField<FieldValue>;
  language: LanguageCode;
  /** Setu is waiting for this before it can close the deal. */
  asked?: boolean;
}) {
  return (
    <div className={`min-w-0 rounded-lg px-2 py-1.5 ${EDGES[field.status] ?? (asked ? EDGES.needs_clarification : "")}`}>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold tabular-nums">
        {field.value === null ? <span aria-label="not set">–</span> : renderValue(refTo, field.value, language)}
        {field.status === "empty" && asked && (
          <span className={`rounded px-1.5 text-xs font-normal ${TONES.needs_clarification}`}>?</span>
        )}
        {field.status !== "empty" && (
          <span className={`rounded px-1.5 text-xs font-normal ${TONES[field.status]}`}>{LABELS[language].status[field.status]}</span>
        )}
      </dd>
    </div>
  );
}

export function DealCard({ deal, language }: { deal: DealState; language: LanguageCode }) {
  const labels = LABELS[language];
  const { fields } = SETU_LINES[language];
  const totals = computeTotals(deal);
  const confirmed = deal.phase === "confirmed";
  const { asked } = deal;
  const askedLine = (lineId: string, field: string) => Boolean(asked && "lineId" in asked && asked.lineId === lineId && asked.field === field);

  return (
    <section
      aria-label="Deal card"
      lang={language}
      className={`rounded-xl border-2 bg-white ${confirmed ? "border-buyer" : "border-line"}`}
    >
      <div className={`flex items-baseline justify-between rounded-t-[0.6rem] px-4 py-2 ${confirmed ? "bg-buyer text-white" : ""}`}>
        <h3 className="font-semibold">{labels.dealCard}</h3>
        {confirmed && <span className="text-sm font-semibold">✓ {labels.dealDone}</span>}
      </div>

      {deal.lines.length === 0 && <p className="px-4 pb-1 text-sm text-muted">{labels.emptyCard}</p>}

      {deal.lines.map((line) => {
        const history = priceHistory(deal, line.id);
        const amount = lineTotal(line);
        return (
          <div
            key={line.id}
            className={`border-t border-line px-2 py-2 ${askedLine(line.id, "product") || askedLine(line.id, "size") ? "bg-notice" : ""}`}
          >
            <div className="flex items-baseline justify-between gap-2 px-2">
              <h4 className="text-sm font-semibold">{lineLabel(line)}</h4>
              {amount !== null && <span className="text-sm tabular-nums">{formatINR(amount)}</span>}
            </div>
            <dl className="grid grid-cols-2">
              <Field label={fields.quantity} refTo={{ lineId: line.id, field: "quantity" }} field={line.quantity} language={language} asked={askedLine(line.id, "quantity")} />
              <Field label={fields.price} refTo={{ lineId: line.id, field: "price" }} field={line.price} language={language} asked={askedLine(line.id, "price")} />
            </dl>
            {history.length > 1 && (
              <p className="px-2 text-xs text-muted tabular-nums">
                {labels.priceHistory}:{" "}
                {history.map((entry, index) => (
                  <span key={entry.turnId + index}>
                    {index > 0 && " → "}
                    <span className={entry.by === "seller" ? "text-seller" : "text-buyer"}>
                      {formatINR((entry.to as Price).amount)}
                      <span className="sr-only"> ({entry.by})</span>
                    </span>
                  </span>
                ))}
              </p>
            )}
          </div>
        );
      })}

      <dl className="grid grid-cols-2 border-t border-line px-2 py-1">
        {TERM_NAMES.map((term) => (
          <Field key={term} label={fields[term]} refTo={{ term }} field={deal.terms[term] as DealField<FieldValue>} language={language} asked={Boolean(asked && "term" in asked && asked.term === term)} />
        ))}
      </dl>

      {totals && (
        <dl className="grid grid-cols-3 gap-2 border-t border-line px-4 py-2 text-sm tabular-nums">
          <div><dt className="text-xs text-muted">{labels.subtotal}</dt><dd>{formatINR(totals.subtotal)}</dd></div>
          <div><dt className="text-xs text-muted">{deal.terms.gst.value === "inclusive" ? labels.gstIncluded : labels.gst}</dt><dd>{formatINR(totals.gst)}</dd></div>
          <div><dt className="text-xs text-muted">{labels.total}</dt><dd className="text-lg font-semibold">{formatINR(totals.total)}</dd></div>
        </dl>
      )}
    </section>
  );
}
