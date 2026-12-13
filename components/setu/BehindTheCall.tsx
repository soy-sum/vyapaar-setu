"use client";

// "Behind the call" (13 Dec): turn by turn, what Setu heard, what the AI proposed, and what our
// own code checked, held back or changed. The seller's app only (it may show her floor); it is
// off by default, shown live during a call and on the call's page afterwards.

import { useState } from "react";
import { traceCounters, type TraceCheck, type TurnTrace } from "@/lib/finale/trace";
import { Chip, LockIcon } from "../Icons";
import { CARD } from "./SetuShell";

const TONE = { ok: "good", warn: "attention", fail: "bad", info: "neutral" } as const;
const MARK = { ok: "✓", warn: "⚠", fail: "✗", info: "·" } as const;
const KIND: Record<TraceCheck["kind"], string> = {
  numbers: "Number", unit: "Unit", product: "Product", floor: "Floor", change: "Changed", readback: "Read-back", held: "Held", script: "Script",
};
const SOURCE = { ai: "AI translation (checked)", template: "Our template", phrase: "Fixed line" } as const;

const ms = (value: number | null | undefined) => (typeof value === "number" ? `${(value / 1000).toFixed(1)} s` : "—");

function CheckChip({ check }: { check: TraceCheck }) {
  return (
    <span title={check.reason}>
      <Chip tone={TONE[check.status]}>
        {check.private && <LockIcon className="size-3.5" />}
        {MARK[check.status]} {KIND[check.kind]}
      </Chip>
    </span>
  );
}

function TraceRow({ trace, names }: { trace: TurnTrace; names: { seller: string; buyer: string } }) {
  const [open, setOpen] = useState(false);
  const toOther = trace.spoken.filter((s) => s.leg !== trace.speaker && !s.private);
  return (
    <li className={`rounded-xl border px-3 py-2 ${trace.overrode ? "border-attention-edge bg-attention/40" : "border-line"}`}>
      <button type="button" className="block w-full text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className={`text-[13px] font-semibold ${trace.speaker === "seller" ? "text-seller" : "text-buyer"}`}>
            {names[trace.speaker]} · turn {trace.turnId}{trace.overrode ? " · our code stepped in" : ""}
          </span>
          <span className="text-[13px] text-muted tabular-nums">
            {trace.interpreter.path === "fast" ? "fast path" : trace.interpreter.path === "full" ? "full check" : trace.interpreter.path}
            {trace.timing?.totalMs ? ` · ${ms(trace.timing.totalMs)}` : ""}
          </span>
        </div>
        <p lang={trace.language} className="mt-1">{trace.heard.text || "—"}</p>
        {toOther.map((s, i) => <p key={i} className="text-sm text-muted">→ {s.text}</p>)}
        {trace.checks.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">{trace.checks.map((c, i) => <CheckChip key={i} check={c} />)}</div>
        )}
        {trace.interpreter.failed && <p className="mt-1 text-sm text-bad-ink">{trace.interpreter.failed}</p>}
      </button>
      {open && (
        <div className="mt-2 grid gap-2 border-t border-line pt-2 text-sm">
          <div>
            <p className="font-semibold">Checks</p>
            {trace.checks.length === 0 ? <p className="text-muted">Nothing to check: no figures or terms.</p> : (
              <ul className="mt-1 space-y-0.5">
                {trace.checks.map((c, i) => (
                  <li key={i}>{MARK[c.status]} <span className="font-medium">{KIND[c.kind]}:</span> {c.reason}{c.private && <span className="text-muted"> (only you see this)</span>}</li>
                ))}
              </ul>
            )}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <p className="font-semibold">AI proposed</p>
              {trace.proposed ? (
                <>
                  <p className="text-muted">{trace.proposed.intent} · confidence {Math.round(trace.proposed.confidence * 100)}%</p>
                  <ul>{trace.proposed.terms.map((t, i) => <li key={i}>{t.what}: {t.value}</li>)}</ul>
                </>
              ) : <p className="text-muted">No AI proposal ({trace.interpreter.path === "keypad" ? "a key press" : trace.interpreter.path === "fast" ? "translation only" : "none"}).</p>}
            </div>
            <div>
              <p className="font-semibold">Accepted on the card</p>
              {trace.accepted.length ? <ul>{trace.accepted.map((t, i) => <li key={i}>{t.what}: {t.value}</li>)}</ul> : <p className="text-muted">Nothing changed.</p>}
            </div>
          </div>
          <div>
            <p className="font-semibold">Spoken</p>
            <ul>{trace.spoken.map((s, i) => (
              <li key={i}>
                {s.private && <LockIcon className="mr-1 inline size-3.5" />}
                <span className="font-medium">To {names[s.leg]}:</span> {s.text} <span className="text-muted">({SOURCE[s.source]})</span>
              </li>
            ))}</ul>
          </div>
          <p className="text-muted tabular-nums">
            Models: {trace.interpreter.models.join(" + ") || "—"}{trace.interpreter.winner ? ` · answered: ${trace.interpreter.winner} in ${ms(trace.interpreter.ms)}` : ""}
            {trace.interpreter.staleDropped ? ` · ${trace.interpreter.staleDropped} late result dropped` : ""}
            {" · "}speech-to-text {ms(trace.heard.sttMs)} · first audio {ms(trace.timing?.ttsFirstAudioMs)} · turn {ms(trace.timing?.totalMs)}
          </p>
        </div>
      )}
    </li>
  );
}

export function BehindTheCall({ traces, names }: { traces: TurnTrace[]; names: { seller: string; buyer: string } }) {
  const c = traceCounters(traces);
  const newest = [...traces].sort((a, b) => b.turnId - a.turnId);
  return (
    <section className={CARD} aria-label="Behind the call">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-bold">Behind the call</h2>
        <span className="flex items-center gap-1 text-[13px] text-muted"><LockIcon className="size-4" />Only you see this</span>
      </div>
      <p className="mt-1 text-sm text-muted">What Setu heard, what the AI proposed, and what our own checks did, turn by turn.</p>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center tabular-nums sm:grid-cols-6">
        {[
          ["Turns", c.turns], ["Figures checked", c.figuresChecked], ["Units asked", c.unitsAsked],
          ["Below floor", c.belowFloor], ["Late results dropped", c.staleDropped], ["Avg turn", ms(c.avgTurnMs)],
        ].map(([label, value]) => (
          <div key={label as string} className="rounded-lg bg-surface-2 px-2 py-1.5">
            <dd className="font-display text-lg font-bold">{value}</dd>
            <dt className="text-[12px] text-muted">{label}</dt>
          </div>
        ))}
      </dl>
      {newest.length === 0 ? <p className="mt-3 text-muted">Turns appear here as people speak.</p> : (
        <ol className="mt-3 space-y-2">{newest.map((t) => <TraceRow key={t.turnId} trace={t} names={names} />)}</ol>
      )}
    </section>
  );
}
