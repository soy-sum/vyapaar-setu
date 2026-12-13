"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatINR } from "@/lib/deal/format";
import { renderTerm, renderValue } from "@/lib/deal/lines";
import type { FieldValue, Price, Quantity } from "@/lib/deal/types";
import { api, END_TEXT, isFinished, problem, STATUS_TEXT } from "@/lib/finale/client";
import type { CallRow, TurnRow } from "@/lib/finale/db";
import { Chip, FileIcon, LockIcon } from "../Icons";
import { CARD, ErrorLine } from "./SetuShell";
import { QuotationCard, type LiveData } from "./QuotationCard";
import { BehindTheCall } from "./BehindTheCall";
import type { TurnTrace } from "@/lib/finale/trace";
import { languageName } from "./BuyersPage";

interface CallData {
  call: CallRow & { final_terms: unknown; quotation: unknown; buyer: { id: string; name: string; language: string; city?: string | null } | null; deal?: { id: string; title: string; status: string } };
  turns: TurnRow[];
  /** "Behind the call": each turn's trace (seller only). */
  traces?: TurnTrace[];
  links: Record<string, string>;
}

interface FinalTerms {
  phase: string;
  lines: { product: string | null; sizeMm: number | null; quantity: Quantity | null; price: Price | null }[];
  terms: { creditDays: number | null; freightPaidBy: string | null; deliveryDays: number | null; gst: string | null };
  totals: { subtotal: number; gst: number; total: number } | null;
}

interface QuotationInfo {
  number: string;
  total: number;
  whatsapp: Record<"seller" | "buyer", { ok: boolean; error?: string }>;
}

const statusTone = (status: string) => (status === "confirmed" ? "good" : status === "not_confirmed" ? "attention" : isFinished(status) ? "neutral" : "heard");

const WA_TEXT: Record<string, string> = {
  WHATSAPP_NOT_SET: "WhatsApp not set",
  NO_PHONE: "no phone number",
  NOT_SENT: "WhatsApp not set or not delivered",
};

function waStatus(result: { ok: boolean; error?: string } | undefined) {
  if (!result) return "—";
  if (result.ok) return "sent on WhatsApp";
  const error = result.error ?? "";
  if (error.endsWith("_131047")) return "not sent: needs an approved WhatsApp template (24-hour window)";
  return `not sent (${WA_TEXT[error] ?? error})`;
}

/** A call's live transcript (polled every second until it ends), final terms and quotation. */
export function CallView({ callId, sellerName = "You" }: { callId: string; sellerName?: string }) {
  const [data, setData] = useState<CallData | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** "Behind the call": off by default. */
  const [behind, setBehind] = useState(false);
  const turns = useRef<TurnRow[]>([]);
  const end = useRef<HTMLLIElement>(null);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    turns.current = [];
    const poll = async () => {
      const after = turns.current.at(-1)?.seq ?? 0;
      const result = await api<CallData>(`/calls/${callId}?after=${after}`);
      if (stop) return;
      if (result.ok) {
        turns.current = [...turns.current, ...result.data.turns.filter((t) => t.seq > after)];
        setData({ ...result.data, turns: turns.current });
        setError(null);
        // Quotation links appear a little after the call ends, so look once more.
        const done = isFinished(result.data.call.status) && (result.data.call.status !== "confirmed" || result.data.call.quotation);
        if (!done) timer = setTimeout(poll, 1000);
      } else {
        setError(problem(result));
        timer = setTimeout(poll, 3000);
      }
    };
    void poll();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [callId]);

  const count = data?.turns.length ?? 0;
  // Braces matter: newer browsers return a Promise from scrollIntoView, and an effect that
  // returns one crashes React, which once ended a live app call (9 Dec 2026).
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [count]);

  if (!data) return <section className={CARD}><p className="text-muted">Loading the call…</p><ErrorLine text={error} /></section>;
  const { call } = data;
  const buyerName = call.buyer?.name ?? "Buyer";
  const terms = call.final_terms as FinalTerms | null;
  const quotation = call.quotation as QuotationInfo | null;
  const who = (turn: TurnRow) => (turn.speaker === "seller" ? sellerName : turn.speaker === "buyer" ? buyerName : "Setu");
  const live = call.live as LiveData | null | undefined;

  const transcript = (
      <section className={CARD} aria-live="polite">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-xl font-bold">Live transcript</h2>
          <Chip tone={statusTone(call.status)}>{STATUS_TEXT[call.status] ?? call.status}</Chip>
          {call.end_reason && <span className="text-sm text-muted">{END_TEXT[call.end_reason] ?? call.end_reason}</span>}
        </div>
        <ErrorLine text={error} />
        {data.turns.length === 0 && <p className="mt-4 text-muted">{isFinished(call.status) ? "Nothing was said in this call." : "Waiting for the first words…"}</p>}
        <ol className="mt-4 space-y-3">
          {data.turns.map((turn) =>
            turn.visibility === "seller_only" ? (
              <li key={turn.seq} className="rounded-xl border border-attention-edge bg-attention px-4 py-3 text-attention-ink">
                <p className="flex items-center gap-1 text-[13px] font-semibold"><LockIcon className="size-4" />Setu, to you only</p>
                <p lang={turn.lang ?? undefined} className="text-lg">{turn.original_text}</p>
              </li>
            ) : (
              <li key={turn.seq} className={`rounded-2xl border border-line px-4 py-3 ${turn.speaker === "seller" ? "bg-seller-tint" : "bg-buyer-tint"}`}>
                <p className={`text-[13px] font-semibold ${turn.speaker === "seller" ? "text-seller" : "text-buyer"}`}>{who(turn)}</p>
                <p lang={turn.lang ?? undefined} className="text-xl leading-snug">{turn.original_text}</p>
                {turn.translated_text
                  ? <p className="mt-1 text-muted">→ {turn.translated_text}</p>
                  : <p className="mt-1 text-[13px] text-muted">Not passed on: Setu asked to check first.</p>}
              </li>
            ),
          )}
          <li ref={end} aria-hidden />
        </ol>
      </section>
  );

  // M6.3: with a live card, the card is the main element and the conversation sits beneath it.
  const toggle = (
    <label className="flex min-h-11 cursor-pointer items-center justify-end gap-2 text-sm font-semibold">
      <input type="checkbox" checked={behind} onChange={(e) => setBehind(e.target.checked)} className="size-5" />
      Behind the call
    </label>
  );
  const panel = behind ? <BehindTheCall traces={data.traces ?? []} names={{ seller: sellerName, buyer: buyerName }} /> : null;

  if (live?.card) {
    return (
      <div className={`mx-auto grid gap-5 ${behind ? "max-w-6xl lg:grid-cols-[minmax(0,36rem)_minmax(0,1fr)] lg:items-start" : "max-w-xl"}`}>
        <div className="grid gap-5">
          {toggle}
          {dealLink()}
          <QuotationCard live={live} callId={call.id} buyer={{ name: buyerName, city: call.buyer?.city, language: languageName(call.buyer?.language ?? "") }} ended={isFinished(call.status) || call.ended_at !== null} />
          {quotationSection()}
          {transcript}
        </div>
        {panel && <div className="lg:sticky lg:top-4">{panel}</div>}
      </div>
    );
  }

  function dealLink() {
    if (!call.deal || !isFinished(call.status)) return null;
    return (
      <Link href={`/setu/deals/${call.deal.id}`} className={`${CARD} flex items-center justify-between gap-3 font-semibold`}>
        <span>Deal: {call.deal.title}<span className="block text-sm font-normal text-muted">Summary, buyer&apos;s answer and the bill</span></span>
        <span aria-hidden>→</span>
      </Link>
    );
  }

  function quotationSection() {
    if (!(quotation || call.status === "confirmed")) return null;
    return (
          <section className={CARD}>
            <h2 className="font-display text-xl font-bold">Quotation {quotation?.number ?? ""}</h2>
            {!quotation && <p className="mt-2 text-muted">Being prepared…</p>}
            {quotation && (
              <ul className="mt-3 space-y-2 text-sm">
                {(["seller", "buyer"] as const).map((leg) => (
                  <li key={leg} className="flex flex-wrap items-center gap-2">
                    <FileIcon />
                    {data!.links[leg]
                      ? <a className="font-semibold text-seller underline" href={data!.links[leg]} target="_blank" rel="noreferrer">{leg === "seller" ? "Your copy" : `${buyerName}'s copy`} (PDF)</a>
                      : <span className="font-semibold">{leg === "seller" ? "Your copy" : `${buyerName}'s copy`}</span>}
                    <span className="basis-full pl-6 text-muted">{waStatus(quotation.whatsapp?.[leg])}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <div className="lg:col-span-2">{toggle}</div>
      {panel && <div className="lg:col-span-2">{panel}</div>}
      <div className="lg:col-span-2 empty:hidden">{dealLink()}</div>
      {transcript}

      <aside className="grid content-start gap-5">
        <section className={CARD}>
          <h2 className="font-display text-xl font-bold">Final terms</h2>
          {!terms || terms.lines.length === 0 ? (
            <p className="mt-2 text-muted">{isFinished(call.status) ? "No terms were agreed." : "Filled in when the call ends."}</p>
          ) : (
            <div className="mt-3 space-y-2 tabular-nums">
              {terms.lines.map((line, i) => (
                <div key={i}>
                  <p className="font-semibold">{line.product ?? "?"} {line.sizeMm ? `${line.sizeMm} mm` : ""}</p>
                  <p className="text-muted">
                    {line.quantity ? renderValue({ lineId: "", field: "quantity" }, line.quantity, "en-IN") : "—"} · {line.price ? renderValue({ lineId: "", field: "price" }, line.price, "en-IN") : "—"}
                  </p>
                </div>
              ))}
              {(["creditDays", "freightPaidBy", "deliveryDays"] as const).map((term) =>
                terms.terms[term] === null ? null : <p key={term}>{renderTerm(term, terms.terms[term] as FieldValue, "en-IN")}</p>,
              )}
              {terms.totals && (
                <dl className="mt-2 border-t border-line pt-2">
                  <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatINR(terms.totals.subtotal)}</dd></div>
                  <div className="flex justify-between"><dt>GST</dt><dd>{formatINR(terms.totals.gst)}</dd></div>
                  <div className="flex justify-between font-bold"><dt>Total</dt><dd className="font-display text-2xl">{formatINR(terms.totals.total)}</dd></div>
                </dl>
              )}
              <p><Chip tone={terms.phase === "confirmed" ? "good" : "attention"}>{terms.phase === "confirmed" ? "Confirmed by both" : "Not confirmed"}</Chip></p>
            </div>
          )}
        </section>
        {quotationSection()}
      </aside>
    </div>
  );
}
