import { DEAL_FIELDS } from "@/lib/deal/state";
import type { DealCard as Deal } from "@/lib/deal/types";

export function DealCard({ deal }: { deal: Deal }) {
  const filled = DEAL_FIELDS.filter(({ name }) => deal[name].value !== null).length;
  return (
    <section aria-label="Deal card" className="rounded-xl border border-line bg-white">
      <div className="flex items-baseline justify-between border-b border-line px-4 py-3">
        <h3 className="font-semibold">Deal card</h3>
        <span className="text-sm text-muted tabular-nums">
          {filled} of {DEAL_FIELDS.length} filled
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-x-6 px-4 py-2">
        {DEAL_FIELDS.map(({ name, label }) => (
          <div key={name} className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
            <dt className="text-muted">{label}</dt>
            <dd className="font-semibold tabular-nums">{deal[name].value ?? <span aria-label="not set">–</span>}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
