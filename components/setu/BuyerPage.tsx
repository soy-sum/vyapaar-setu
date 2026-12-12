"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatINR } from "@/lib/deal/format";
import { AppCall, type AppCallView } from "@/lib/finale/app-call";
import { api, DEAL_STATUS_TEXT, dayText, END_TEXT, isFinished, problem, STATUS_TEXT } from "@/lib/finale/client";
import type { Buyer, Seller } from "@/lib/finale/db";
import { Chip, LockIcon, PRIMARY, SECONDARY } from "../Icons";
import { AppCallPanel } from "./AppCallPanel";
import { languageName, StateSelect } from "./BuyersPage";
import { gstType } from "@/lib/finale/gst";
import { CallView } from "./CallView";
import { Contained } from "./Contained";
import { CARD, ErrorLine, INPUT, LABEL, SetuShell } from "./SetuShell";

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

/**
 * The buyer's city (default delivery place on a call) and state (IGST or CGST + SGST on bills),
 * shown with what they decide and editable here.
 */
function BuyerPlace({ buyer, sellerState, onSaved }: { buyer: Buyer; sellerState: string | null; onSaved: (b: Buyer) => void }) {
  const [editing, setEditing] = useState(false);
  const [city, setCity] = useState(buyer.city ?? "");
  const [state, setState] = useState(buyer.state ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const type = gstType(sellerState, buyer.state);
  const gstLine =
    type === "igst" ? `Bills: IGST (${sellerState} → ${buyer.state})`
      : type === "cgst_sgst" ? `Bills: CGST + SGST (both in ${buyer.state})`
        : !buyer.state ? "Set their state to choose IGST or CGST + SGST on bills."
          : "Set your own state in your profile to choose IGST or CGST + SGST.";

  if (!editing) {
    return (
      <div className="mt-3 rounded-xl border border-line px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p><span className="font-semibold">{[buyer.city, buyer.state].filter(Boolean).join(", ") || "City and state not set"}</span></p>
          <button type="button" className={`${SECONDARY} min-h-9 px-3 py-1 text-sm`} onClick={() => { setCity(buyer.city ?? ""); setState(buyer.state ?? ""); setEditing(true); }}>Edit</button>
        </div>
        <p className="text-sm text-muted">{buyer.city ? `Setu delivers to ${buyer.city} unless they say otherwise. ` : ""}{gstLine}</p>
        {!sellerState && buyer.state && <Link href="/setu/profile" className="text-sm underline">Open your profile</Link>}
      </div>
    );
  }
  return (
    <form
      className="mt-3 rounded-xl border border-seller-ring px-3 py-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        const result = await api<Buyer>(`/buyers/${buyer.id}`, { method: "PATCH", body: { city, state } });
        setBusy(false);
        if (!result.ok) return setError(problem(result));
        onSaved(result.data);
        setEditing(false);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className={LABEL} htmlFor="bp-city">City (default delivery place)</label><input id="bp-city" className={INPUT} value={city} onChange={(e) => setCity(e.target.value)} /></div>
        <div><label className={LABEL} htmlFor="bp-state">State (IGST or CGST + SGST)</label><StateSelect id="bp-state" value={state} onChange={setState} /></div>
      </div>
      <div className="mt-3 flex gap-2">
        <button type="submit" className={PRIMARY} disabled={busy}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className={SECONDARY} disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
      </div>
      <p className="mt-2 text-sm text-muted">Bills not yet sent use the new state. Bills already sent stay as they are.</p>
      <ErrorLine text={error} />
    </form>
  );
}

interface BuyerDeals {
  deals: { id: string; title: string; status: string; total: number | null; dueDate: string | null; updatedAt: string; open: boolean }[];
  owed: number;
  lastRates: { label: string; rate: string }[];
}

export function BuyerPage({ buyerId }: { buyerId: string }) {
  const [buyer, setBuyer] = useState<Buyer | null>(null);
  const [info, setInfo] = useState<BuyerDeals | null>(null);
  /** SPEC 14.4: a new deal, or continue an open one ("let me think", a change). */
  const [dealChoice, setDealChoice] = useState<string>("new");
  const [seller, setSeller] = useState<Seller | null>(null);
  const [calls, setCalls] = useState<CallListItem[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [b, s, c, d] = await Promise.all([
      api<Buyer[]>("/buyers"),
      api<Seller>("/profile"),
      api<CallListItem[]>(`/calls?buyerId=${encodeURIComponent(buyerId)}`),
      api<BuyerDeals>(`/buyers/${encodeURIComponent(buyerId)}`),
    ]);
    if (d.ok) setInfo(d.data);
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
    const r = await api<{ callId: string; join: string | null }>("/calls", { method: "POST", body: { buyerId, mode: "app", ...(dealChoice !== "new" ? { dealId: dealChoice } : {}) } });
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

  const openDeals = info?.deals.filter((deal) => deal.open) ?? [];

  return (
    <SetuShell title={buyer?.name ?? "Buyer"}>
      <div className="grid gap-5">
        <section className={CARD}>
          {buyer && (
            <p className="text-muted tabular-nums">{buyer.phone} · speaks {languageName(buyer.language)}{buyer.language_confirmed ? " (confirmed on a call)" : ""}</p>
          )}
          {buyer && <BuyerPlace buyer={buyer} sellerState={seller?.state ?? null} onSaved={setBuyer} />}
          {openDeals.length > 0 && (
            <fieldset className="mt-4">
              <legend className="text-[13px] font-medium text-muted">This call is for</legend>
              <div className="mt-1 grid gap-2">
                {[{ id: "new", title: "A new deal" }, ...openDeals.slice(0, 2).map((deal) => ({ id: deal.id, title: `Continue “${deal.title}” · ${new Date(deal.updatedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` }))].map((option) => (
                  <label key={option.id} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-[10px] border px-3 ${dealChoice === option.id ? "border-seller bg-seller-tint" : "border-line"}`}>
                    <input type="radio" name="deal-choice" checked={dealChoice === option.id} onChange={() => setDealChoice(option.id)} />
                    {option.title}
                  </label>
                ))}
              </div>
            </fieldset>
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
                  const r = await api<{ callId: string }>("/calls", { method: "POST", body: { buyerId, ...(dealChoice !== "new" ? { dealId: dealChoice } : {}) } });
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
        {info && (
          <section className={CARD}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-xl font-bold">Deals</h2>
              {info.owed > 0 && <span className="font-semibold tabular-nums">Owes you {formatINR(info.owed)}</span>}
            </div>
            {info.deals.length === 0 && <p className="mt-2 text-muted">No deals yet. A call starts one.</p>}
            <ul className="mt-2 divide-y divide-line-soft">
              {info.deals.map((deal) => {
                const status = DEAL_STATUS_TEXT[deal.status] ?? { text: deal.status, tone: "neutral" as const };
                return (
                  <li key={deal.id}>
                    <Link href={`/setu/deals/${deal.id}`} className="flex flex-wrap items-center gap-2 py-3 tabular-nums hover:bg-surface-2">
                      <span className="font-semibold">{deal.title}</span>
                      <Chip tone={status.tone}>{status.text}</Chip>
                      {deal.status === "bill_sent" && deal.dueDate && <span className="text-sm text-muted">due {dayText(deal.dueDate)}</span>}
                      {deal.total !== null && <span className="ml-auto font-semibold">{formatINR(deal.total)}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
            {info.lastRates.length > 0 && (
              <div className="mt-3 rounded-xl border border-line bg-neutral px-3 py-2">
                <p className="flex items-center gap-1 text-[13px] font-semibold text-muted"><LockIcon className="size-4" />Only you see this · last rate to {buyer?.name ?? "this buyer"}</p>
                <ul className="mt-1 text-sm">{info.lastRates.map((r) => <li key={r.label}>{r.label}: {r.rate}</li>)}</ul>
              </div>
            )}
          </section>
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
