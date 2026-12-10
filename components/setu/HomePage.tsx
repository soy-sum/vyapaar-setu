"use client";

// The seller's home (SPEC-phone-calls 14.8): what she checks first every morning. Who she has to
// collect money from, and who to ping; then this week's line, first-bill readiness, and the one
// main action, Call a buyer, pinned at the bottom.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatINR } from "@/lib/deal/format";
import { api, dayText, problem } from "@/lib/finale/client";
import type { CollectItem, Home, PingItem } from "@/lib/finale/home";
import { Chip, PRIMARY, SECONDARY } from "../Icons";
import { CARD, ErrorLine, SetuShell } from "./SetuShell";

interface HomeData {
  seller: { name: string };
  home: Home;
  firstBill: string[];
  buyers: number;
}

const PING_TEXT: Record<PingItem["reason"], (buyer: string) => string> = {
  no_reply: (buyer) => `${buyer} has not answered the summary for a day`,
  change_asked: (buyer) => `${buyer} wants to change something`,
  no_agreement: () => "The last call ended without agreement",
  agreed_not_sent: () => "Agreed on the call; the summary did not go out",
};

function dueText(item: CollectItem) {
  if (item.overdueDays > 0) return { text: `${item.overdueDays} day${item.overdueDays === 1 ? "" : "s"} overdue`, tone: "bad" as const };
  if (item.overdueDays === 0) return { text: "Due today", tone: "attention" as const };
  return { text: `Due ${dayText(item.dueDate)}`, tone: "neutral" as const };
}

/** "98000 00002" → a wa.me link, from the seller's own WhatsApp. */
const waLink = (phone: string) => {
  const digits = phone.replace(/\D/g, "");
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`;
};

function CollectRow({ item, onDone }: { item: CollectItem; onDone: (message: string) => void }) {
  const [busy, setBusy] = useState<"remind" | "paid" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const due = dueText(item);

  async function act(kind: "remind" | "paid") {
    if (kind === "paid" && !window.confirm(`Mark ${formatINR(item.amount)} from ${item.buyer} as paid?`)) return;
    setBusy(kind);
    setError(null);
    const result = kind === "remind"
      ? await api<{ whatsapp: { ok: boolean } }>(`/deals/${item.dealId}/remind`, { method: "POST" })
      : await api(`/deals/${item.dealId}`, { method: "POST", body: { action: "mark_paid" } });
    setBusy(null);
    if (!result.ok) return setError(problem(result));
    if (kind === "remind") onDone((result.data as { whatsapp: { ok: boolean } }).whatsapp.ok ? `Reminder sent to ${item.buyer} on WhatsApp.` : `Reminder not sent: WhatsApp is not set up, or ${item.buyer} has not written in 24 hours.`);
    else onDone(`${formatINR(item.amount)} from ${item.buyer} marked paid.`);
  }

  return (
    <li className="py-3">
      <Link href={`/setu/deals/${item.dealId}`} className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">{item.buyer}</span>
        <span className="font-display text-xl font-bold tabular-nums">{formatINR(item.amount)}</span>
      </Link>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
        <Chip tone={due.tone}>{due.text}</Chip>
        <span className="text-muted">{item.title}</span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" className={SECONDARY} disabled={busy !== null} onClick={() => void act("remind")}>{busy === "remind" ? "Sending…" : "Remind on WhatsApp"}</button>
        <button type="button" className={SECONDARY} disabled={busy !== null} onClick={() => void act("paid")}>{busy === "paid" ? "Saving…" : "Mark paid"}</button>
      </div>
      <ErrorLine text={error} />
    </li>
  );
}

export function HomePage() {
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await api<HomeData>("/home");
    if (result.ok) {
      setData(result.data);
      setError(null);
    } else setError(problem(result));
  }, []);
  useEffect(() => { void load(); }, [load]);

  const home = data?.home;
  return (
    <SetuShell title={data ? `Namaste, ${data.seller.name}` : "Home"}>
      <div className="mx-auto grid max-w-xl gap-5 pb-24">
        <ErrorLine text={error} />
        {notice && <p role="status" className="rounded-[10px] border border-good-edge bg-good px-3 py-2 text-sm text-good-ink">{notice}</p>}

        {/* 1. To collect */}
        <section className={CARD}>
          <h2 className="font-display text-xl font-bold">To collect</h2>
          {!home && <p className="mt-2 text-muted">Loading…</p>}
          {home && home.toCollect.length === 0 && <p className="mt-2 text-muted">Nobody owes you money right now. Bills you send show up here with their due date.</p>}
          <ul className="divide-y divide-line-soft">
            {home?.toCollect.map((item) => <CollectRow key={item.dealId} item={item} onDone={(message) => { setNotice(message); void load(); }} />)}
          </ul>
        </section>

        {/* 2. To ping */}
        <section className={CARD}>
          <h2 className="font-display text-xl font-bold">To ping</h2>
          {home && home.toPing.length === 0 && <p className="mt-2 text-muted">Nobody is waiting on you.</p>}
          <ul className="divide-y divide-line-soft">
            {home?.toPing.map((item) => (
              <li key={item.dealId} className="py-3">
                <Link href={`/setu/deals/${item.dealId}`} className="block">
                  <span className="font-semibold">{item.buyer}</span>
                  <span className="block text-sm text-muted">{PING_TEXT[item.reason](item.buyer)} · {item.title}</span>
                </Link>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Link href={`/setu/buyers/${item.buyerId}`} className={`${SECONDARY} flex items-center justify-center`}>Call</Link>
                  {item.phone
                    ? <a href={waLink(item.phone)} target="_blank" rel="noreferrer" className={`${SECONDARY} flex items-center justify-center`}>Message</a>
                    : <span />}
                </div>
              </li>
            ))}
          </ul>
        </section>

        {/* 3. One line */}
        {home && (
          <p className="text-center font-semibold tabular-nums">
            {formatINR(home.dueThisWeek)} to collect this week · <span className={home.overdue > 0 ? "text-bad-ink" : ""}>{formatINR(home.overdue)} overdue</span>
          </p>
        )}

        {/* 4. Get ready for your first bill */}
        {data && data.firstBill.length > 0 && (
          <section className={`${CARD} border-attention-edge`}>
            <h2 className="font-display text-xl font-bold">Get ready for your first bill</h2>
            <p className="mt-1 text-muted">Bills need these. Add them once:</p>
            <ul className="mt-2 list-disc pl-5">{data.firstBill.map((gap) => <li key={gap}>{gap}</li>)}</ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <Link href="/setu/profile" className={`${SECONDARY} flex items-center`}>Open profile</Link>
              <Link href="/setu/catalogue" className={`${SECONDARY} flex items-center`}>Open products</Link>
            </div>
          </section>
        )}
      </div>

      {/* 5. Call a buyer: the main action, pinned at the bottom. */}
      <div className="fixed inset-x-0 bottom-0 border-t border-line bg-surface px-5 py-3">
        <div className="mx-auto max-w-xl">
          <Link href="/setu/buyers" className={`${PRIMARY} flex w-full items-center justify-center text-lg`}>Call a buyer</Link>
        </div>
      </div>
    </SetuShell>
  );
}
