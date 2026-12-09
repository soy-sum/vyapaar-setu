import { describe, expect, it } from "vitest";
import { DEAL_STATUSES, dueDate, isDealStatus, isOpenDeal, nextDealStatus, type DealEvent, type DealStatus } from "./deal-status";

/** Plays events in order; throws on a move that is not allowed. */
function play(events: DealEvent[], from: DealStatus = "drafting"): DealStatus {
  return events.reduce<DealStatus>((status, event) => {
    const next = nextDealStatus(status, event);
    if (!next) throw new Error(`${event} not allowed from ${status}`);
    return next;
  }, from);
}

describe("deal statuses", () => {
  it("follow the happy path: call, agreed, summary, confirmed, bill, paid", () => {
    expect(play(["call_started", "agreed_on_call", "summary_sent", "buyer_confirmed", "bill_sent", "marked_paid"])).toBe("paid");
  });

  it("'let me think' sends a summary without agreement, and a later call picks the deal up again", () => {
    expect(play(["call_started", "summary_sent"])).toBe("summary_sent");
    expect(play(["call_started", "summary_sent", "call_started", "agreed_on_call"])).toBe("agreed_on_call");
  });

  it("a change request can be followed by a new call, a new summary, or a late confirm", () => {
    const changed = play(["agreed_on_call", "summary_sent", "buyer_asked_change"]);
    expect(changed).toBe("changes_asked");
    expect(nextDealStatus(changed, "call_started")).toBe("drafting");
    expect(nextDealStatus(changed, "summary_sent")).toBe("summary_sent");
    expect(nextDealStatus(changed, "buyer_confirmed")).toBe("order_confirmed");
  });

  it("never moves backwards: a confirmed order is closed to new calls and cannot be agreed again", () => {
    for (const closed of ["order_confirmed", "bill_sent", "paid"] as DealStatus[]) {
      expect(nextDealStatus(closed, "call_started")).toBeNull();
      expect(nextDealStatus(closed, "agreed_on_call")).toBeNull();
      expect(isOpenDeal(closed)).toBe(false);
    }
    expect(nextDealStatus("drafting", "bill_sent")).toBeNull();
    expect(nextDealStatus("drafting", "buyer_confirmed")).toBeNull();
    expect(nextDealStatus("paid", "marked_paid")).toBeNull();
    // A corrected bill may be sent again; paying is possible before the bill too.
    expect(nextDealStatus("bill_sent", "bill_sent")).toBe("bill_sent");
    expect(nextDealStatus("order_confirmed", "marked_paid")).toBe("paid");
  });

  it("knows its statuses and computes the due date", () => {
    expect(DEAL_STATUSES).toHaveLength(7);
    expect(isDealStatus("summary_sent")).toBe(true);
    expect(isDealStatus("confirmed")).toBe(false);
    expect(dueDate("2026-12-13", 30)).toBe("2027-01-12");
    expect(dueDate("2026-12-13", 0)).toBe("2026-12-13");
  });
});
