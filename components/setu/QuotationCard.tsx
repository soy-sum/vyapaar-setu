"use client";

// The live quotation card (SPEC-phone-calls 14.6): the main element of a live call. It fills
// as the deal is agreed; the seller can Skip a term still to agree, and tap Confirm at the
// read-back instead of saying yes. Seller's app only: the private strip has her floors.

import { useState } from "react";
import type { CardEvent, CardFigure, LiveCard } from "@/lib/deal/card";
import { floorGapText } from "@/lib/deal/card";
import { formatINR } from "@/lib/deal/format";
import { api, problem } from "@/lib/finale/client";
import { Chip, LockIcon, PRIMARY, TickIcon } from "../Icons";
import { CARD, ErrorLine } from "./SetuShell";

export interface LiveData {
  card: LiveCard;
  talk: { phase: string; speaker: "seller" | "buyer" | null; waitingFor: "seller" | "buyer" | null };
  events: (CardEvent & { at: string })[];
  at: string;
}

const STATUS: Record<LiveCard["status"], { text: string; tone: "heard" | "attention" | "good" }> = {
  drafting: { text: "Drafting", tone: "heard" },
  reading_back: { text: "Reading back…", tone: "attention" },
  agreed_on_call: { text: "Agreed on call", tone: "good" },
};

const OPENING = ["idle", "dialing_seller", "dialing_buyer", "buyer_language", "buyer_consent", "buyer_opening"];

/** One line on who has the floor and what Setu is doing (no system words). */
export function talkLine(talk: LiveData["talk"], buyer: string, ended: boolean): string {
  if (ended) return "The call has ended.";
  if (OPENING.includes(talk.phase)) return `Setu is greeting ${buyer} and asking to go ahead…`;
  if (talk.phase === "interpreting") return talk.speaker === "buyer" ? `${buyer} spoke · Setu is translating…` : "You spoke · Setu is translating…";
  if (talk.phase === "speaking") return talk.speaker === "buyer" ? `Setu is passing on what ${buyer} said…` : "Setu is passing on what you said…";
  if (talk.phase === "ending") return "Setu is saying goodbye…";
  if (talk.waitingFor === "buyer") return `Waiting for ${buyer} to answer`;
  if (talk.waitingFor === "seller") return "Setu asked you: answer when ready";
  return "Speak when ready";
}

function Figure({ figure, by }: { figure: CardFigure; by: (party: "seller" | "buyer") => string }) {
  if (figure.text === null) return <span className="text-faint">{figure.state === "checking" ? "Setu is checking…" : "—"}</span>;
  const box =
    figure.state === "confirmed" ? "border border-good-edge bg-good text-good-ink"
      : figure.state === "checking" ? "border border-dashed border-attention-edge bg-attention text-attention-ink"
        : "border border-dashed border-line";
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2">
      {figure.changed && <s className="text-faint">{figure.changed.from}</s>}
      <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 ${box}`}>
        {figure.state === "confirmed" && <TickIcon className="size-4" />}
        {figure.text}
      </span>
      {figure.state === "confirming" && <span className="text-[13px] text-muted">confirming…</span>}
      {figure.state === "checking" && <span className="text-[13px] text-attention-ink">checking…</span>}
      {figure.changed && <span className="text-[13px] text-muted">changed by {by(figure.changed.by)}</span>}
    </span>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-1.5">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

function Slot({ who, answer }: { who: string; answer: boolean | null }) {
  const tone = answer === true ? "border-good-edge bg-good text-good-ink" : answer === false ? "border-bad-edge bg-bad text-bad-ink" : "border-dashed border-line text-muted";
  return (
    <div className={`flex-1 rounded-xl border px-3 py-2 text-center ${tone}`}>
      <p className="text-[13px] font-medium">{who}</p>
      <p className="font-display text-lg font-bold">{answer === true ? "Yes" : answer === false ? "No" : "…"}</p>
    </div>
  );
}

/**
 * A product Setu could not match (13 Dec): the call went on; the seller says which of her products
 * it is, or keeps it as said. The read-back waits for this.
 */
function PickProduct({ said, choices, busy, onPick }: {
  said: string;
  choices: LiveCard["choices"];
  busy: boolean;
  onPick: (choice: { product: string; sizeMm: number } | { keep: true }) => void;
}) {
  const [value, setValue] = useState("");
  return (
    <div className="mt-2 rounded-xl border border-attention-edge bg-attention px-3 py-2 text-attention-ink">
      <p className="text-sm font-semibold">Which product is “{said}”? The call goes on; pick it before the deal is closed.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <select aria-label={`Product for ${said}`} className="min-h-11 flex-1 rounded-[10px] border border-line bg-surface px-2 text-ink" value={value} onChange={(e) => setValue(e.target.value)}>
          <option value="">Choose from your products…</option>
          {choices.map((c) => <option key={c.label} value={c.label}>{c.label}</option>)}
        </select>
        <button
          type="button"
          className="min-h-11 rounded-[10px] bg-seller px-3 font-semibold text-white disabled:opacity-50"
          disabled={busy || !value}
          onClick={() => {
            const c = choices.find((entry) => entry.label === value);
            if (c) onPick({ product: c.product, sizeMm: c.sizeMm });
          }}
        >
          {busy ? "Saving…" : "Use this"}
        </button>
      </div>
      <button type="button" className="mt-1 min-h-11 text-sm underline disabled:opacity-50" disabled={busy} onClick={() => onPick({ keep: true })}>
        Keep “{said}” as said (not in my product list)
      </button>
    </div>
  );
}

export function QuotationCard({
  live, callId, buyer, ended,
}: {
  live: LiveData;
  callId: string;
  buyer: { name: string; city?: string | null; language: string };
  ended: boolean;
}) {
  const { card } = live;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const by = (party: "seller" | "buyer") => (party === "seller" ? "you" : buyer.name);
  const status = STATUS[card.status];

  const tap = async (key: string, body: { kind: "confirm"; version?: number } | { kind: "skip"; term: string } | { kind: "pick"; lineId: string; product?: string; sizeMm?: number; keep?: boolean }) => {
    setBusy(key);
    setError(null);
    const result = await api(`/calls/${callId}/tap`, { method: "POST", body });
    if (!result.ok) setError(problem(result));
    setBusy(null);
  };

  const canConfirm = !ended && card.status === "reading_back" && card.readBack?.seller === null;
  const totals = card.totals;
  const gstLabel = !totals ? "GST"
    : totals.gstType === "cgst_sgst" ? `CGST + SGST${totals.gstRate !== null ? ` (${totals.gstRate / 2}% + ${totals.gstRate / 2}%)` : ""}`
      : `${totals.gstType === "igst" ? "IGST" : "GST"}${totals.gstRate !== null ? ` (${totals.gstRate}%)` : ""}`;

  return (
    <section className={`${CARD} tabular-nums`} aria-live="polite" aria-label="Quotation">
      {/* 1. Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">
          {buyer.name}{buyer.city ? ` · ${buyer.city}` : ""} · <span className="text-muted">{buyer.language}</span>
        </p>
        <Chip tone={status.tone}>{status.text}</Chip>
      </div>
      <p className="mt-3 rounded-xl bg-surface-2 px-3 py-2 font-display text-lg font-semibold">{talkLine(live.talk, buyer.name, ended)}</p>

      {/* 2. Items */}
      <h3 className="mt-4 text-[13px] font-semibold uppercase tracking-wide text-muted">Items</h3>
      {card.items.length === 0 ? (
        <p className="mt-1 text-muted">Nothing yet. Items appear as they are said.</p>
      ) : (
        <ul className="mt-1 divide-y divide-line-soft">
          {card.items.map((item) => (
            <li key={item.id} className="py-2">
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-semibold">{item.label}</p>
                <p className="font-semibold">{item.amount === null ? "—" : formatINR(item.amount)}</p>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                <Figure figure={item.quantity} by={by} />
                <Figure figure={item.rate} by={by} />
              </div>
              {item.unmatched && !ended && (
                <PickProduct
                  said={item.label}
                  choices={card.choices}
                  busy={busy === `pick-${item.id}`}
                  onPick={(choice) => tap(`pick-${item.id}`, { kind: "pick", lineId: item.id, ...choice })}
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {/* 3. Terms */}
      <h3 className="mt-4 text-[13px] font-semibold uppercase tracking-wide text-muted">Terms</h3>
      <dl className="mt-1 divide-y divide-line-soft">
        <Row label="Freight"><Figure figure={card.terms.freight} by={by} /></Row>
        <Row label="Delivery"><Figure figure={card.terms.delivery} by={by} /></Row>
        <Row label="Payment">
          <Figure figure={card.terms.payment} by={by} />
          {card.terms.dueInDays !== null && card.terms.dueInDays > 0 && <span className="block text-[13px] text-muted">due {card.terms.dueInDays} days after the bill</span>}
        </Row>
        <Row label="GST"><Figure figure={card.terms.gst} by={by} /></Row>
        <Row label="Valid for"><span>{card.terms.validityDays} days</span></Row>
      </dl>

      {/* 4. Totals */}
      {totals && (
        <dl className="mt-3 border-t border-line pt-2">
          <Row label="Subtotal">{formatINR(totals.subtotal)}</Row>
          <Row label={gstLabel}>
            {totals.inclusive ? `${formatINR(totals.gst)} (included)` : formatINR(totals.gst)}
            {card.terms.gst.text === null && <span className="block text-[13px] text-muted">if extra · not agreed yet</span>}
          </Row>
          <div className="flex items-baseline justify-between pt-1">
            <dt className="font-semibold">Grand total</dt>
            <dd className="font-display text-3xl font-bold">{formatINR(totals.total)}</dd>
          </div>
          {totals.gstType === null && <p className="text-[13px] text-muted">IGST or CGST + SGST is shown once both states are set.</p>}
        </dl>
      )}

      {/* 5. Still to agree */}
      {card.stillToAgree.length > 0 && !ended && (
        <div className="mt-4 rounded-xl border border-attention-edge bg-attention px-3 py-2 text-attention-ink">
          <p className="font-semibold">Still to agree</p>
          <ul className="mt-1 space-y-1">
            {card.stillToAgree.map((missing) => (
              <li key={missing.key} className="flex items-center justify-between gap-2">
                <span>{missing.label}{missing.ask === "buyer" ? ` · Setu will ask ${buyer.name}` : " · Setu will ask you"}</span>
                {missing.term && (
                  <button type="button" className="min-h-11 rounded-[10px] px-3 font-semibold underline disabled:opacity-60" disabled={busy !== null} onClick={() => tap(`skip-${missing.term}`, { kind: "skip", term: missing.term! })}>
                    {busy === `skip-${missing.term}` ? "Skipping…" : "Skip"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Read-back: the two answers, and the seller's Confirm */}
      {card.readBack && (
        <div className="mt-4">
          {card.status === "reading_back" && <p className="mb-2 font-semibold">Setu is reading the terms back to both of you…</p>}
          <div className="flex gap-3">
            <Slot who="You" answer={card.readBack.seller} />
            <Slot who={buyer.name} answer={card.readBack.buyer} />
          </div>
        </div>
      )}

      {/* 6. Private strip */}
      {card.private.lines.some((line) => line.aboveFloor !== null || line.lastRate) && (
        <div className="mt-4 rounded-xl border border-line bg-neutral px-3 py-2">
          <p className="flex items-center gap-1 text-[13px] font-semibold text-muted"><LockIcon className="size-4" />Only you see this</p>
          <ul className="mt-1 space-y-1 text-sm">
            {card.private.lines.map((line) => (
              <li key={line.id}>
                <span className="font-medium">{line.label}: </span>
                {line.aboveFloor !== null && <span className={line.aboveFloor < 0 ? "font-semibold text-bad-ink" : ""}>{floorGapText(line.aboveFloor)}</span>}
                {line.lastRate && <span className="text-muted">{line.aboveFloor !== null ? " · " : ""}last time {line.lastRate}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <ErrorLine text={error} />

      {/* One main action, pinned at the bottom on a phone */}
      {canConfirm && (
        <div className="sticky bottom-0 -mx-5 mt-4 border-t border-line bg-surface px-5 pb-1 pt-3">
          <button type="button" className={`${PRIMARY} w-full text-lg`} disabled={busy !== null} onClick={() => tap("confirm", { kind: "confirm", version: card.version })}>
            {busy === "confirm" ? "Confirming…" : "Confirm: counts as your yes"}
          </button>
          <p className="mt-1 text-center text-[13px] text-muted">Or say yes on the call.</p>
        </div>
      )}
      {card.status === "drafting" && card.readBack?.buyer === false && !ended && (
        <p className="mt-3 text-sm text-muted">{buyer.name} wanted a change. Setu asked what to change.</p>
      )}
    </section>
  );
}
