"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatINR } from "@/lib/deal/format";
import { AppCall, type AppCallView } from "@/lib/finale/app-call";
import { api, END_TEXT, isFinished, problem, STATUS_TEXT } from "@/lib/finale/client";
import type { Buyer, Seller } from "@/lib/finale/db";
import { Chip, PRIMARY, SECONDARY } from "../Icons";
import { AppCallPanel } from "./AppCallPanel";
import { languageName } from "./BuyersPage";
import { CallView } from "./CallView";
import { Contained } from "./Contained";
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

  // App-to-phone: this browser is the seller's side of the call.
  const appCall = useRef<AppCall | null>(null);
  const [appView, setAppView] = useState<AppCallView | null>(null);
  const appBusy = appView !== null && ["starting", "joining", "live"].includes(appView.status);
  useEffect(() => () => appCall.current?.hangup(), []);

  async function startAppCall() {
    setError(null);
    const call = new AppCall(setAppView);
    appCall.current = call;
    setAppView(call.view);
    // The microphone and sound are switched on inside this click, as browsers require.
    if (!(await call.prepare())) return;
    const r = await api<{ callId: string; join: string | null }>("/calls", { method: "POST", body: { buyerId, mode: "app" } });
    if (!r.ok || !r.data.join) {
      call.hangup();
      setAppView(null);
      setError(r.ok ? "The call server did not send a link to join." : problem(r));
      return;
    }
    setActive(r.data.callId);
    call.join(r.data.join);
    void load();
  }

  return (
    <SetuShell title={buyer?.name ?? "Buyer"}>
      <div className="grid gap-5">
        <section className={CARD}>
          {buyer && (
            <p className="text-muted tabular-nums">{buyer.phone} · speaks {languageName(buyer.language)}{buyer.language_confirmed ? " (confirmed on a call)" : ""}</p>
          )}
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <button
                type="button"
                disabled={starting || !buyer || appBusy}
                className={`${PRIMARY} w-full text-lg disabled:opacity-50`}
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
              <p className="mt-1.5 text-sm text-muted">Setu rings you first{seller?.phone ? ` (${seller.phone})` : ""}, then {buyer?.name ?? "the buyer"}. Each of you hears only your own language.</p>
            </div>
            <div>
              <button
                type="button"
                disabled={starting || !buyer || appBusy}
                className={`${SECONDARY} w-full text-lg disabled:opacity-50`}
                onClick={() => void startAppCall()}
              >
                Call from the app
              </button>
              <p className="mt-1.5 text-sm text-muted">You talk here, in this browser (headphones help). Setu rings only {buyer?.name ?? "the buyer"}.</p>
            </div>
          </div>
          <ErrorLine text={error} />
        </section>
        {appView && (
          <AppCallPanel
            view={appView}
            buyer={buyer?.name ?? "the buyer"}
            onMute={(muted) => appCall.current?.setMuted(muted)}
            onKey={(digit) => appCall.current?.press(digit)}
            onHangup={() => appCall.current?.hangup()}
          />
        )}
        {active && (
          <Contained key={active} label="The live transcript">
            <CallView callId={active} sellerName={seller?.name ?? "You"} />
          </Contained>
        )}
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
