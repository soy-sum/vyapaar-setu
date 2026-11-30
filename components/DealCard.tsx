import { formatINR, formatNumber } from "@/lib/deal/format";
import { lineLabel } from "@/lib/deal/lines";
import { computeTotals, floorBreaches } from "@/lib/deal/pricing";
import { priceHistory, TERM_NAMES } from "@/lib/deal/state";
import type { DealField, DealState, FieldValue, LineItem, Price, TermName } from "@/lib/deal/types";
import { Chip, LockIcon, type ChipTone } from "./Icons";

const TERM_LABELS: Record<TermName, string> = { creditDays: "Credit", freightPaidBy: "Freight", deliveryDays: "Delivery", gst: "GST" };

function termText(term: TermName, value: FieldValue): string {
  if (term === "freightPaidBy") return `Paid by ${value}`;
  if (term === "gst") return value === "extra" ? "18% extra" : "18% included";
  return `${term === "deliveryDays" ? "Within " : ""}${formatNumber(value as number)} days`;
}

function statusChip(field: DealField<unknown>, heard: string): { tone: ChipTone; text: string } | null {
  switch (field.status) {
    case "heard":
      return { tone: "heard", text: heard };
    case "needs_clarification":
      return { tone: "attention", text: "needs unit" };
    case "conflict":
      return { tone: "bad", text: "conflict" };
    case "awaiting_confirmation":
      return { tone: "neutral", text: "to confirm" };
    case "confirmed":
      return { tone: "good", text: "confirmed" };
    default:
      return null;
  }
}

const RANK: ChipTone[] = ["bad", "attention", "heard", "neutral", "good"];

function LineCard({ line, deal, belowFloor }: { line: LineItem; deal: DealState; belowFloor: boolean }) {
  const { asked } = deal;
  const askedHere = Boolean(asked && "lineId" in asked && asked.lineId === line.id);
  const chips = [statusChip(line.price, "heard"), statusChip(line.quantity, "heard")].filter((chip) => chip !== null);
  if (belowFloor && line.price.status !== "confirmed") chips.push({ tone: "attention", text: "below floor" });
  if (askedHere) chips.push({ tone: "attention", text: "Setu asked" });
  chips.sort((a, b) => RANK.indexOf(a.tone) - RANK.indexOf(b.tone));
  const chip = chips[0];
  const price = line.price.value;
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
          {line.quantity.value ? `${formatNumber(line.quantity.value.amount)} ${line.quantity.value.unit ?? "?"}` : <span className="text-faint">quantity?</span>}
        </span>
        <span className="text-right">
          {older.map((amount) => (
            <s key={amount} className="mr-1.5 text-faint">{formatINR(amount)}</s>
          ))}
          {price ? (
            <>
              <strong>{formatINR(price.amount)}</strong> / {price.unit ? price.unit.slice(4) : "?"}
            </>
          ) : (
            <span className="text-faint">no price yet</span>
          )}
        </span>
      </div>
    </article>
  );
}

/** Seller only. */
export function DealCard({ deal }: { deal: DealState }) {
  const totals = computeTotals(deal);
  const breaches = floorBreaches(deal).map(({ line }) => line.id);
  const { asked } = deal;

  return (
    <section aria-label="Deal card" className="flex flex-col gap-3 border-line bg-surface-2 p-4 max-lg:border-y lg:min-h-0 lg:border-l">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-bold">Deal card</h2>
        <span className="flex items-center gap-1 text-[13px] text-muted"><LockIcon className="size-4" />Only you see this</span>
      </div>

      <div className="flex flex-col gap-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        {deal.lines.length === 0 && <p className="text-sm text-muted">Products, quantities and prices fill in here as you talk.</p>}
        {deal.lines.map((line) => (
          <LineCard key={line.id} line={line} deal={deal} belowFloor={breaches.includes(line.id)} />
        ))}

        <dl className="rounded-xl border border-line bg-surface px-4 py-1">
          {TERM_NAMES.map((term) => {
            const field = deal.terms[term] as DealField<FieldValue>;
            const wanted = Boolean(asked && "term" in asked && asked.term === term);
            const chip = wanted ? { tone: "attention" as const, text: "Setu asked" } : statusChip(field, term === "gst" ? "heard" : "asked");
            return (
              <div key={term} className="flex min-h-10 flex-wrap items-center justify-between gap-x-2 border-b border-line-soft py-1.5 last:border-0">
                <dt className="text-[13px] text-muted">{TERM_LABELS[term]}</dt>
                <dd className="flex flex-wrap items-center justify-end gap-2 text-[15px]">
                  {field.value === null ? (
                    <span className="text-faint">{term === "gst" ? "18% extra" : "not agreed yet"}</span>
                  ) : (
                    termText(term, field.value)
                  )}
                  {chip && <Chip tone={chip.tone}>{chip.text}</Chip>}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-line pt-3">
        <span className="text-[13px] text-muted">{deal.phase === "confirmed" ? "Subtotal, confirmed" : "Running total, not final"}</span>
        <span className="font-display text-2xl font-bold tabular-nums">{totals ? formatINR(totals.subtotal) : <span className="text-faint">–</span>}</span>
      </div>
    </section>
  );
}
