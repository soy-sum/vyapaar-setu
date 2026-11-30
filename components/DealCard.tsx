import { lineLabel, renderValue } from "@/lib/deal/lines";
import { TERM_NAMES } from "@/lib/deal/state";
import type { DealState, TermName } from "@/lib/deal/types";

const TERM_LABELS: Record<TermName, string> = {
  creditDays: "Credit",
  freightPaidBy: "Freight",
  deliveryDays: "Delivery",
  gst: "GST",
};

/** Basic view. Field statuses and price history are added with the sample deal. */
export function DealCard({ deal }: { deal: DealState }) {
  return (
    <section aria-label="Deal card" className="rounded-xl border border-line bg-white">
      <h3 className="border-b border-line px-4 py-3 font-semibold">Deal card</h3>
      {deal.lines.length === 0 ? (
        <p className="px-4 pt-3 text-sm text-muted">Products, quantities and prices will fill in here.</p>
      ) : (
        <ul className="px-4 pt-2 text-sm">
          {deal.lines.map((line) => (
            <li key={line.id} className="flex flex-wrap justify-between gap-x-4 py-1.5">
              <span>{lineLabel(line)}</span>
              <span className="font-semibold tabular-nums">
                {line.quantity.value ? renderValue({ lineId: line.id, field: "quantity" }, line.quantity.value, "en-IN") : "–"}
                {" · "}
                {line.price.value ? renderValue({ lineId: line.id, field: "price" }, line.price.value, "en-IN") : "–"}
              </span>
            </li>
          ))}
        </ul>
      )}
      <dl className="grid grid-cols-2 gap-x-6 px-4 py-2">
        {TERM_NAMES.map((term) => {
          const { value } = deal.terms[term];
          return (
            <div key={term} className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
              <dt className="text-muted">{TERM_LABELS[term]}</dt>
              <dd className="font-semibold">
                {value === null ? <span aria-label="not set">–</span> : renderValue({ term }, value, "en-IN")}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
