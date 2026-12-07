"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatINR } from "@/lib/deal/format";
import { api, END_TEXT, isFinished, problem, STATUS_TEXT } from "@/lib/finale/client";
import type { Buyer, Seller } from "@/lib/finale/db";
import { Chip, PRIMARY } from "../Icons";
import { languageName } from "./BuyersPage";
import { CallView } from "./CallView";
import { CARD, ErrorLine, SetuShell } from "./SetuShell";

export interface CallListItem {
  id: string;
  buyer_id: string;
  buyer: string;
  status: string;
  end_reason: string | null;
  started_at: string;
  ended_at: string | null;
  total: number | null;
}

export function CallList({ calls, showBuyer }: { calls: CallListItem[]; showBuyer: boolean }) {
  if (calls.length === 0) return <p className="mt-3 text-muted">No calls yet.</p>;
  return (
    <ul className="mt-3 divide-y divide-line-soft">
      {calls.map((call) => (
        <li key={call.id}>
          <Link href={`/setu/calls/${call.id}`} className="flex flex-wrap items-center gap-3 py-3 tabular-nums hover:bg-surface-2">
            <span>{new Date(call.started_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span>
            {showBuyer && <span className="font-semibold">{call.buyer}</span>}
            <Chip tone={call.status === "confirmed" ? "good" : call.status === "not_confirmed" ? "attention" : isFinished(call.status) ? "neutral" : "heard"}>{STATUS_TEXT[call.status] ?? call.status}</Chip>
            {call.end_reason && call.end_reason !== "confirmed" && <span className="text-sm text-muted">{END_TEXT[call.end_reason] ?? call.end_reason}</span>}
            {call.total !== null && <span className="ml-auto font-semibold">{formatINR(call.total)}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function BuyerPage({ buyerId }: { buyerId: string }) {
  const [buyer, setBuyer] = useState<Buyer | null>(null);
  const [seller, setSeller] = useState<Seller | null>(null);
  const [calls, setCalls] = useState<CallListItem[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [b, s, c] = await Promise.all([
      api<Buyer[]>("/buyers"),
      api<Seller>("/profile"),
      api<CallListItem[]>(`/calls?buyerId=${encodeURIComponent(buyerId)}`),
    ]);
    if (!b.ok) return setError(problem(b));
    setBuyer(b.data.find((x) => x.id === buyerId) ?? null);
    if (s.ok) setSeller(s.data);
    if (c.ok) {
      setCalls(c.data);
      // A call still going on (say, after a reload) is shown live.
      const running = c.data.find((call) => !isFinished(call.status));
      if (running) setActive((current) => current ?? running.id);
    }
  }, [buyerId]);
  useEffect(() => { void load(); }, [load]);

  return (
    <SetuShell title={buyer?.name ?? "Buyer"}>
      <div className="grid gap-5">
        <section className={CARD}>
          {buyer && (
            <p className="text-muted tabular-nums">{buyer.phone} · speaks {languageName(buyer.language)}{buyer.language_confirmed ? " (confirmed on a call)" : ""}</p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={starting || !buyer}
              className={`${PRIMARY} text-lg disabled:opacity-50`}
              onClick={async () => {
                setStarting(true);
                setError(null);
                const r = await api<{ callId: string }>("/calls", { method: "POST", body: { buyerId } });
                setStarting(false);
                if (r.ok) { setActive(r.data.callId); void load(); } else setError(problem(r));
              }}
            >
              {starting ? "Starting…" : "Start deal call"}
            </button>
            <p className="text-sm text-muted">Setu rings you first{seller?.phone ? ` (${seller.phone})` : ""}, then {buyer?.name ?? "the buyer"}. Each of you hears only your own language.</p>
          </div>
          <ErrorLine text={error} />
        </section>
        {active && <CallView key={active} callId={active} sellerName={seller?.name ?? "You"} />}
        <section className={CARD}>
          <h2 className="font-display text-xl font-bold">Calls with {buyer?.name ?? "this buyer"}</h2>
          <CallList calls={calls} showBuyer={false} />
        </section>
      </div>
    </SetuShell>
  );
}

export function HistoryPage() {
  const [calls, setCalls] = useState<CallListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api<CallListItem[]>("/calls").then((r) => (r.ok ? setCalls(r.data) : setError(problem(r))));
  }, []);
  return (
    <SetuShell title="Deal history">
      <section className={CARD}>
        <ErrorLine text={error} />
        {calls && <CallList calls={calls} showBuyer />}
      </section>
    </SetuShell>
  );
}

export function CallPage({ callId }: { callId: string }) {
  const [sellerName, setSellerName] = useState("You");
  useEffect(() => {
    void api<Seller>("/profile").then((r) => r.ok && setSellerName(r.data.name));
  }, []);
  return (
    <SetuShell title="Deal call">
      <CallView callId={callId} sellerName={sellerName} />
    </SetuShell>
  );
}
