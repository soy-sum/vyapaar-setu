"use client";

import { useState } from "react";
import { api, problem } from "@/lib/finale/client";
import { SECONDARY } from "../Icons";
import { Profile } from "./BuyersPage";
import { CARD, ErrorLine, SetuShell } from "./SetuShell";

/**
 * "Reset demo" (13 Dec): back to the demo's starting point between mentors, in one tap.
 * Behind the passcode or sign-in, like the rest of the app.
 */
function ResetDemo() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function reset() {
    const sure = window.confirm(
      "Reset the demo?\n\nThis permanently deletes every deal, with its calls, transcripts and bills, and cannot be undone.\n\nIt then restores the demo profile, the three products and Ram's two past deals. Your name, phone and language, and every buyer's phone number, are kept.",
    );
    if (!sure) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const result = await api<{ products: number; deals: number; buyer: string }>("/demo/reset", { method: "POST" });
    setBusy(false);
    if (!result.ok) return setError(problem(result));
    setDone(`Demo reset: ${result.data.products} products, ${result.data.deals} past deals with ${result.data.buyer}. Reload any open page.`);
  }

  return (
    <section className={CARD}>
      <h2 className="font-display text-xl font-bold">Reset demo</h2>
      <p className="mt-1 text-sm text-muted">Between demos: deletes all deals, calls and bills, and puts back the demo profile, products and two past deals.</p>
      <button type="button" className={`${SECONDARY} mt-3 text-bad-ink`} disabled={busy} onClick={() => void reset()}>
        {busy ? "Resetting…" : "Reset demo"}
      </button>
      {done && <p role="status" className="mt-3 rounded-[10px] border border-good-edge bg-good px-3 py-2 text-sm text-good-ink">{done}</p>}
      <ErrorLine text={error} />
    </section>
  );
}

export function ProfilePage() {
  return (
    <SetuShell title="Your profile">
      <div className="grid gap-5">
        <Profile />
        <ResetDemo />
      </div>
    </SetuShell>
  );
}
