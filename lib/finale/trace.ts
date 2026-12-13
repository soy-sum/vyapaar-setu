// "Behind the call" (13 Dec): for every turn, what Setu heard, what the AI proposed, and what
// our own code checked, held back or changed. Built by the call server (call-server/src/call/
// trace.ts), saved on the turn (turns.trace), shown in the seller's app only. It may hold her
// floor (a below-floor check): it is never spoken or sent toward the buyer.

export type CheckKind = "numbers" | "unit" | "product" | "floor" | "change" | "readback" | "held" | "script";
/** ok ✓ · warn ⚠ (asked, held, waiting, private) · fail ✗ (blocked or removed) · info. */
export type CheckStatus = "ok" | "warn" | "fail" | "info";

export interface TraceCheck {
  kind: CheckKind;
  status: CheckStatus;
  /** Short and plain, e.g. "₹1,480 matched 'चौदह सौ अस्सी'". */
  reason: string;
  /** Seller only (her floor). */
  private?: boolean;
}

export interface TraceSpoken {
  leg: "seller" | "buyer";
  text: string;
  /** ai: the AI's translation (checked); template: built by our code from the card; phrase: a fixed line. */
  source: "ai" | "template" | "phrase";
  private?: boolean;
}

export interface TraceTerm {
  /** "E6013 2.5 mm price", "Credit". */
  what: string;
  value: string;
}

export interface TurnTrace {
  turnId: number;
  /** The speaker's line in the transcript (turns.seq); null when nothing was noted. */
  seq: number | null;
  speaker: "seller" | "buyer";
  language: string;
  heard: { text: string; sttMs: number | null };
  interpreter: {
    /** fast: no figures, translated and spoken at once; full: the deal engine's check; keypad: a key, no AI. */
    path: "fast" | "full" | "keypad" | "none";
    models: string[];
    winner: string | null;
    ms: number | null;
    /** Late or repeated results for this turn that were dropped without touching the deal. */
    staleDropped: number;
    failed?: string;
  };
  /** As the AI proposed them, before our checks. */
  proposed: { intent: string; confidence: number; terms: TraceTerm[] } | null;
  /** What reached the deal card this turn. */
  accepted: TraceTerm[];
  checks: TraceCheck[];
  spoken: TraceSpoken[];
  timing: { ttsFirstAudioMs: number | null; totalMs: number | null } | null;
  /** Our code overrode or held back the AI this turn (blocked a number, asked for a unit, held a figure). */
  overrode: boolean;
  at: string;
}

export interface TraceCounters {
  turns: number;
  figuresChecked: number;
  unitsAsked: number;
  belowFloor: number;
  staleDropped: number;
  avgTurnMs: number | null;
}

export function traceCounters(traces: TurnTrace[]): TraceCounters {
  const totals = traces.map((t) => t.timing?.totalMs).filter((ms): ms is number => typeof ms === "number");
  return {
    turns: traces.length,
    figuresChecked: traces.reduce((n, t) => n + t.checks.filter((c) => c.kind === "numbers" && c.status !== "info").length, 0),
    unitsAsked: traces.reduce((n, t) => n + t.checks.filter((c) => c.kind === "unit" && c.status === "warn").length, 0),
    belowFloor: traces.reduce((n, t) => n + t.checks.filter((c) => c.kind === "floor").length, 0),
    staleDropped: traces.reduce((n, t) => n + t.interpreter.staleDropped, 0),
    avgTurnMs: totals.length ? Math.round(totals.reduce((a, b) => a + b, 0) / totals.length) : null,
  };
}
