// A deal's status (SPEC-phone-calls 14.3) and the only moves allowed between them. Plain code,
// used by the call server and the app, so a deal can never skip backwards by mistake.

export const DEAL_STATUSES = ["drafting", "agreed_on_call", "summary_sent", "changes_asked", "order_confirmed", "bill_sent", "paid"] as const;
export type DealStatus = (typeof DEAL_STATUSES)[number];

export type DealEvent =
  /** A call starts on this deal (new, or continuing after "let me think" or a change). */
  | "call_started"
  /** Both said yes at the read-back (or the seller tapped Confirm and the buyer said yes). */
  | "agreed_on_call"
  /** The WhatsApp deal summary went to the buyer (also after "let me think"). */
  | "summary_sent"
  /** The buyer tapped Confirm order. */
  | "buyer_confirmed"
  /** The buyer tapped Change something. */
  | "buyer_asked_change"
  /**
   * The seller marks the order confirmed because the buyer confirmed another way (a call, a
   * message), e.g. while WhatsApp is not set up. The deal records that it was the seller.
   */
  | "seller_marked_confirmed"
  /** The seller reviewed and sent the proforma invoice or estimate. */
  | "bill_sent"
  /** The seller tapped Mark paid. */
  | "marked_paid";

const MOVES: Record<DealEvent, { from: readonly DealStatus[]; to: DealStatus }> = {
  // A confirmed order is closed: changing it means a new deal.
  call_started: { from: ["drafting", "agreed_on_call", "summary_sent", "changes_asked"], to: "drafting" },
  agreed_on_call: { from: ["drafting"], to: "agreed_on_call" },
  summary_sent: { from: ["drafting", "agreed_on_call", "summary_sent", "changes_asked"], to: "summary_sent" },
  // The buyer may answer an earlier summary even after asking for a change.
  buyer_confirmed: { from: ["summary_sent", "changes_asked"], to: "order_confirmed" },
  buyer_asked_change: { from: ["summary_sent"], to: "changes_asked" },
  seller_marked_confirmed: { from: ["agreed_on_call", "summary_sent", "changes_asked"], to: "order_confirmed" },
  // A corrected bill may be sent again.
  bill_sent: { from: ["order_confirmed", "bill_sent"], to: "bill_sent" },
  marked_paid: { from: ["order_confirmed", "bill_sent"], to: "paid" },
};

/** The status after an event, or null when the event does not apply to a deal in this status. */
export function nextDealStatus(current: DealStatus, event: DealEvent): DealStatus | null {
  const move = MOVES[event];
  return move.from.includes(current) ? move.to : null;
}

export const isDealStatus = (value: unknown): value is DealStatus => DEAL_STATUSES.includes(value as DealStatus);

/** A deal a new call may continue (shown as "Continue <title>" when starting a call). */
export const isOpenDeal = (status: DealStatus) => nextDealStatus(status, "call_started") !== null;

/** "₹ due" counts from the bill date; a deal is owed until it is paid. */
export function dueDate(billDate: string, creditDays: number): string {
  const date = new Date(`${billDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + creditDays);
  return date.toISOString().slice(0, 10);
}
