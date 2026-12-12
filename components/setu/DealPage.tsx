"use client";

// One deal (SPEC-phone-calls 14.7, 14.8): where it stands, the one next step, the bill review
// once the buyer confirms, and what was sent. Phone-first: one main action in the bottom bar.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatINR } from "@/lib/deal/format";
import type { Bill, BillKind } from "@/lib/finale/bill";
import { api, DEAL_STATUS_TEXT, dayText, problem, savedPasscode } from "@/lib/finale/client";
import { dueDate } from "@/lib/finale/deal-status";
import type { DealRow, DocumentRow } from "@/lib/finale/db";
import { Chip, FileIcon, PRIMARY, SECONDARY } from "../Icons";
import { languageName } from "./BuyersPage";
import { CARD, ErrorLine, INPUT, LABEL, SetuShell } from "./SetuShell";

interface DealData {
  deal: DealRow;
  buyer: { id: string; name: string; city: string | null; language: string; phone: string };
  seller: { name: string; billType: string };
  documents: DocumentRow[];
  links: Record<string, string>;
  calls: { id: string; status: string; end_reason: string | null; started_at: string }[];
  draft: { bill: Bill; gaps: string[] } | null;
  draftError: string | null;
}

const WA_NOT_SENT = "Not sent on WhatsApp (WhatsApp not set, or outside the 24-hour window).";

const DRAFT_ERROR: Record<string, string> = {
  NO_TERMS: "No items were agreed on this deal yet.",
  LINE_INCOMPLETE: "An item has no quantity or rate in units yet.",
};

function BottomBar({ children }: { children: React.ReactNode }) {
  return <div className="sticky bottom-0 -mx-5 mt-4 border-t border-line bg-surface px-5 pb-2 pt-3">{children}</div>;
}

function BillReview({ data, onSent }: { data: DealData; onSent: () => void }) {
  const draft = data.draft!;
  const [kind, setKind] = useState<BillKind>(draft.bill.kind);
  const [billDate, setBillDate] = useState(draft.bill.billDate);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"preview" | "send" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const bill = draft.bill;
  const due = bill.payment.creditDays === null ? null : dueDate(billDate, bill.payment.creditDays);
  const gaps = kind === "proforma" ? draft.gaps : draft.gaps.filter((gap) => gap === "Your business name");
  const rate = bill.gstRate;

  async function preview() {
    setBusy("preview");
    setError(null);
    // A new tab cannot send the passcode, so the PDF is fetched here and opened from memory.
    const response = await fetch(`/api/setu/deals/${data.deal.id}/bill`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-setu-passcode": savedPasscode() },
      body: JSON.stringify({ preview: true, kind, billDate, note }),
    }).catch(() => null);
    setBusy(null);
    if (!response?.ok) {
      const json = (await response?.json().catch(() => null)) as { message?: string } | null;
      return setError(json?.message ?? "The preview could not be made. Is the call server running?");
    }
    window.open(URL.createObjectURL(await response.blob()), "_blank", "noopener");
  }

  async function send() {
    setBusy("send");
    setError(null);
    const result = await api<{ number: string; whatsapp: Record<"buyer" | "seller", { ok: boolean }> }>(`/deals/${data.deal.id}/bill`, { method: "POST", body: { kind, billDate, note } });
    setBusy(null);
    if (!result.ok) return setError(problem(result));
    setSent(result.data.whatsapp.buyer.ok ? `${result.data.number} sent to ${data.buyer.name} on WhatsApp.` : `${result.data.number} is saved. ${WA_NOT_SENT}`);
    onSent();
  }

  return (
    <section className={CARD}>
      <h2 className="font-display text-xl font-bold">Review bill</h2>
      <p className="mt-1 text-muted">{data.buyer.name} confirmed the order. Check the bill, then send it.</p>

      <fieldset className="mt-4">
        <legend className={LABEL}>Bill type</legend>
        <div className="mt-1 grid grid-cols-2 gap-2">
          {(["proforma", "estimate"] as const).map((option) => (
            <button key={option} type="button" aria-pressed={kind === option} onClick={() => setKind(option)}
              className={`min-h-11 rounded-[10px] border px-3 font-semibold ${kind === option ? "border-seller bg-seller-tint text-seller" : "border-line"}`}>
              {option === "proforma" ? "Proforma invoice" : "Estimate"}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div><label className={LABEL} htmlFor="bill-date">Bill date</label><input id="bill-date" type="date" className={INPUT} value={billDate} onChange={(e) => setBillDate(e.target.value)} /></div>
        <div><p className={LABEL}>Payment due</p><p className="flex min-h-11 items-center font-semibold">{due ? dayText(due) : "—"}</p></div>
      </div>
      <label className={`${LABEL} mt-3`} htmlFor="bill-note">Note on the bill (optional)</label>
      <textarea id="bill-note" className={`${INPUT} min-h-20`} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: bank details, or dispatch from Ludhiana" />

      {gaps.length > 0 && (
        <div className="mt-4 rounded-xl border border-attention-edge bg-attention px-3 py-2 text-attention-ink">
          <p className="font-semibold">Missing on the bill</p>
          <ul className="mt-1 list-disc pl-5 text-sm">{gaps.map((gap) => <li key={gap}>{gap}</li>)}</ul>
          <p className="mt-1 text-sm">Add them in <Link className="underline" href="/setu/profile">your profile</Link> and <Link className="underline" href="/setu/catalogue">catalogue</Link>, or send without them.</p>
        </div>
      )}

      <dl className="mt-4 divide-y divide-line-soft tabular-nums">
        {bill.lines.map((line, i) => (
          <div key={i} className="flex items-baseline justify-between gap-3 py-2">
            <dt>
              <span className="font-semibold">{line.label}</span>
              {kind === "proforma" && <span className="text-[13px] text-muted"> · HSN {line.hsn ?? "not set"}</span>}
              <span className="block text-sm text-muted">{line.quantity.amount.toLocaleString("en-IN")} {line.quantity.unit} × {formatINR(line.price.amount)} {line.price.unit?.replace("per_", "per ")}</span>
            </dt>
            <dd className="font-semibold">{formatINR(line.amount)}</dd>
          </div>
        ))}
        <div className="flex justify-between py-2"><dt className="text-muted">Taxable value</dt><dd>{formatINR(bill.taxable)}</dd></div>
        {bill.gst.igst !== undefined && <div className="flex justify-between py-2"><dt className="text-muted">IGST{rate !== null ? ` ${rate}%` : ""}</dt><dd>{formatINR(bill.gst.igst)}</dd></div>}
        {bill.gst.cgst !== undefined && <div className="flex justify-between py-2"><dt className="text-muted">CGST{rate !== null ? ` ${rate / 2}%` : ""}</dt><dd>{formatINR(bill.gst.cgst)}</dd></div>}
        {bill.gst.sgst !== undefined && <div className="flex justify-between py-2"><dt className="text-muted">SGST{rate !== null ? ` ${rate / 2}%` : ""}</dt><dd>{formatINR(bill.gst.sgst)}</dd></div>}
        {bill.gst.gst !== undefined && <div className="flex justify-between py-2"><dt className="text-muted">GST{rate !== null ? ` ${rate}%` : ""}</dt><dd>{formatINR(bill.gst.gst)}</dd></div>}
        <div className="flex items-baseline justify-between py-2"><dt className="font-semibold">Grand total</dt><dd className="font-display text-3xl font-bold">{formatINR(bill.total)}</dd></div>
      </dl>
      <p className="text-sm text-muted">Figures are the ones agreed on the call. To change one, call {data.buyer.name} again.</p>

      <ErrorLine text={error} />
      {sent && <p role="status" className="mt-3 rounded-[10px] border border-good-edge bg-good px-3 py-2 text-sm text-good-ink">{sent}</p>}
      <BottomBar>
        <div className="grid grid-cols-[auto_1fr] gap-2">
          <button type="button" className={SECONDARY} disabled={busy !== null} onClick={() => void preview()}>{busy === "preview" ? "Making PDF…" : "Preview PDF"}</button>
          <button type="button" className={`${PRIMARY} text-lg`} disabled={busy !== null} onClick={() => void send()}>{busy === "send" ? "Sending…" : `Send bill to ${data.buyer.name}`}</button>
        </div>
        <p className="mt-1 text-center text-[13px] text-muted">The PDF goes to {data.buyer.name} in {languageName(data.buyer.language)}, and a copy to you.</p>
      </BottomBar>
    </section>
  );
}

/** Sends a summary or bill again that did not go out (it is sent exactly as saved). */
function RetryButton({ dealId, documentId, onDone }: { dealId: string; documentId: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mt-1">
      <button
        type="button"
        className={`${SECONDARY} min-h-9 px-3 py-1 text-sm`}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const result = await api<{ whatsapp: { ok: boolean; error?: string } }>(`/deals/${dealId}/resend`, { method: "POST", body: { documentId } });
          setBusy(false);
          if (!result.ok) return setError(problem(result));
          if (!result.data.whatsapp.ok) return setError(`Still not sent (${result.data.whatsapp.error ?? "WhatsApp"}). Check WhatsApp is set up, and that they joined the sandbox.`);
          onDone();
        }}
      >
        {busy ? "Sending…" : "Retry"}
      </button>
      <ErrorLine text={error} />
    </div>
  );
}

export function DealPage({ dealId }: { dealId: string }) {
  const [data, setData] = useState<DealData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const result = await api<DealData>(`/deals/${dealId}`);
    if (result.ok) {
      setData(result.data);
      setError(null);
    } else setError(problem(result));
  }, [dealId]);
  useEffect(() => { void load(); }, [load]);

  const [notice, setNotice] = useState<string | null>(null);

  async function act(action: "mark_confirmed" | "mark_paid" | "remind") {
    if (action === "mark_paid" && !window.confirm("Mark this deal as paid?")) return;
    setBusy(true);
    setNotice(null);
    const result = action === "remind"
      ? await api<{ whatsapp: { ok: boolean } }>(`/deals/${dealId}/remind`, { method: "POST" })
      : await api(`/deals/${dealId}`, { method: "POST", body: { action } });
    setBusy(false);
    if (!result.ok) return setError(problem(result));
    setError(null);
    if (action === "remind") setNotice((result.data as { whatsapp: { ok: boolean } }).whatsapp.ok ? "Reminder sent on WhatsApp." : `Reminder not sent: ${WA_NOT_SENT.replace("Not sent on WhatsApp ", "")}`);
    void load();
  }
  const markConfirmed = () => act("mark_confirmed");

  if (!data) return <SetuShell title="Deal"><section className={CARD}><p className="text-muted">Loading the deal…</p><ErrorLine text={error} /></section></SetuShell>;
  const { deal, buyer } = data;
  const status = DEAL_STATUS_TEXT[deal.status] ?? { text: deal.status, tone: "neutral" as const };
  const total = (deal.terms as { totals?: { total?: number } } | null)?.totals?.total ?? null;
  const summary = data.documents.filter((d) => d.kind === "summary" && d.recipient === "buyer").at(-1);
  const bills = data.documents.filter((d) => d.kind === "proforma" || d.kind === "estimate");

  return (
    <SetuShell title={deal.title}>
      <div className="mx-auto grid max-w-xl gap-5">
        <section className={CARD}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link href={`/setu/buyers/${buyer.id}`} className="font-semibold underline">{buyer.name}{buyer.city ? ` · ${buyer.city}` : ""}</Link>
            <Chip tone={status.tone}>{status.text}</Chip>
          </div>
          {total !== null && <p className="mt-2 font-display text-3xl font-bold tabular-nums">{formatINR(total)}</p>}
          {deal.due_date && deal.status === "bill_sent" && <p className="mt-1 font-semibold">Payment due {dayText(deal.due_date)}</p>}

          {/* The one next step for this status. */}
          {deal.status === "drafting" && <p className="mt-3 text-muted">Still being agreed. <Link className="underline" href={`/setu/buyers/${buyer.id}`}>Call {buyer.name}</Link> to continue.</p>}
          {(deal.status === "agreed_on_call" || deal.status === "summary_sent" || deal.status === "changes_asked") && (
            <>
              <p className="mt-3">
                {deal.status === "agreed_on_call" && `Both said yes on the call. The WhatsApp summary was not sent${summary ? "" : " yet"}, so ${buyer.name} cannot tap Confirm order.`}
                {deal.status === "summary_sent" && `Waiting for ${buyer.name} to tap Confirm order on WhatsApp.`}
                {deal.status === "changes_asked" && `${buyer.name} wants to change something. Call them to agree it.`}
              </p>
              <BottomBar>
                {deal.status === "changes_asked" ? (
                  <Link href={`/setu/buyers/${buyer.id}`} className={`${PRIMARY} flex w-full items-center justify-center text-lg`}>Call {buyer.name}</Link>
                ) : (
                  <button type="button" className={`${deal.status === "agreed_on_call" ? PRIMARY : SECONDARY} w-full`} disabled={busy} onClick={() => void markConfirmed()}>
                    {busy ? "Saving…" : `${buyer.name} confirmed another way`}
                  </button>
                )}
                <p className="mt-1 text-center text-[13px] text-muted">
                  {deal.status === "changes_asked" ? "The call continues this deal." : "Only if they confirmed on a call or a message. The bill comes next."}
                </p>
              </BottomBar>
            </>
          )}
          {deal.status === "bill_sent" && (
            <BottomBar>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className={SECONDARY} disabled={busy} onClick={() => void act("remind")}>Remind on WhatsApp</button>
                <button type="button" className={PRIMARY} disabled={busy} onClick={() => void act("mark_paid")}>Mark paid</button>
              </div>
            </BottomBar>
          )}
          {notice && <p role="status" className="mt-3 rounded-[10px] border border-good-edge bg-good px-3 py-2 text-sm text-good-ink">{notice}</p>}
          {deal.status === "paid" && deal.paid_at && <p className="mt-3 text-muted">Paid on {new Date(deal.paid_at).toLocaleDateString("en-IN", { dateStyle: "medium" })}.</p>}
          <ErrorLine text={error} />
        </section>

        {deal.status === "order_confirmed" && (data.draft
          ? <BillReview data={data} onSent={() => void load()} />
          : <section className={CARD}><h2 className="font-display text-xl font-bold">Review bill</h2><p className="mt-2 text-muted">{DRAFT_ERROR[data.draftError ?? ""] ?? "The bill could not be drafted."}</p></section>)}

        <section className={CARD}>
          <h2 className="font-display text-xl font-bold">Sent</h2>
          {data.documents.length === 0 && <p className="mt-2 text-muted">Nothing sent yet. The summary goes on WhatsApp when a call ends.</p>}
          <ul className="mt-2 space-y-3 text-sm">
            {data.documents.filter((d) => d.recipient === "buyer").map((doc) => (
              <li key={doc.id} className="flex flex-wrap items-start gap-2">
                <FileIcon />
                <div className="flex-1">
                  <p className="font-semibold">
                    {doc.kind === "summary" ? `Deal summary ${doc.version}` : doc.kind === "quotation" ? `Quotation ${doc.text ?? ""}` : `${doc.kind === "proforma" ? "Proforma invoice" : "Estimate"} ${doc.text ?? ""}`}
                  </p>
                  <p className="text-muted">
                    {doc.sent_at ? `Sent ${new Date(doc.sent_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : WA_NOT_SENT}
                    {doc.buyer_reply === "confirm" && ` · ${buyer.name} tapped Confirm order`}
                    {doc.buyer_reply === "change" && ` · ${buyer.name} asked for a change`}
                  </p>
                  {!doc.sent_at && doc.kind !== "quotation" && <RetryButton dealId={deal.id} documentId={doc.id} onDone={() => void load()} />}
                  {data.links[doc.id] && <a className="font-semibold text-seller underline" href={data.links[doc.id]} target="_blank" rel="noreferrer">Open PDF</a>}
                  {doc.kind === "summary" && doc.text && (
                    <details className="mt-1"><summary className="cursor-pointer text-muted">What {buyer.name} got</summary><p lang={doc.lang ?? undefined} className="mt-1 whitespace-pre-line rounded-lg bg-surface-2 p-2">{doc.text}</p></details>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {bills.length > 0 && <p className="mt-3 text-[13px] text-muted">Your own copies are on WhatsApp in your language.</p>}
        </section>

        {data.calls.length > 0 && (
          <section className={CARD}>
            <h2 className="font-display text-xl font-bold">Calls on this deal</h2>
            <ul className="mt-2 divide-y divide-line-soft">
              {data.calls.map((call) => (
                <li key={call.id}><Link className="flex py-2 underline" href={`/setu/calls/${call.id}`}>{new Date(call.started_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</Link></li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </SetuShell>
  );
}
