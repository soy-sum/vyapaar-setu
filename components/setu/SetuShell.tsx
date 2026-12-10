"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api, savePasscode } from "@/lib/finale/client";
import { PRIMARY } from "../Icons";

const NAV = [
  { href: "/setu", label: "Home" },
  { href: "/setu/buyers", label: "Buyers" },
  { href: "/setu/catalogue", label: "Products" },
  { href: "/setu/history", label: "History" },
  { href: "/setu/profile", label: "Profile" },
];

export const CARD = "rounded-2xl border border-line bg-surface p-5";
export const INPUT = "min-h-11 w-full rounded-[10px] border border-line bg-surface px-3 py-2 text-base";
export const LABEL = "block text-[13px] font-medium text-muted";

type Setup = { database: boolean; callServer: boolean; signedIn?: boolean };

/** The frame of every Setu page: navigation, what is not set up, and the passcode prompt. */
export function SetuShell({ title, children }: { title: string; children: ReactNode }) {
  const path = usePathname();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [locked, setLocked] = useState(false);
  const [passcode, setPasscode] = useState("");

  useEffect(() => {
    void api<Setup>("/status").then((result) => {
      if (result.ok) setSetup(result.data);
      else if (result.error === "PASSCODE_REQUIRED") setLocked(true);
    });
  }, []);

  if (locked) {
    return (
      <main className="mx-auto max-w-md px-5 py-16">
        <form
          className={CARD}
          onSubmit={(event) => {
            event.preventDefault();
            savePasscode(passcode);
            window.location.reload();
          }}
        >
          <h1 className="font-display text-2xl font-bold">Vyapaar Setu</h1>
          <label className={`${LABEL} mt-4`} htmlFor="passcode">Passcode</label>
          <input id="passcode" type="password" autoComplete="current-password" className={`${INPUT} mt-1`} value={passcode} onChange={(e) => setPasscode(e.target.value)} />
          <button type="submit" className={`${PRIMARY} mt-4 w-full`}>Open</button>
        </form>
        <Link href="/setu/sign-in" className={`${CARD} mt-4 block text-center font-semibold text-seller`}>Sign in with your phone</Link>
      </main>
    );
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3">
          <Link href="/setu" className="font-display text-lg font-bold">Vyapaar Setu <span className="text-muted">· phone deals</span></Link>
          <nav className="flex flex-wrap gap-1">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={path === item.href ? "page" : undefined}
                className={`rounded-[10px] px-3 py-2 text-sm font-semibold ${path === item.href ? "bg-seller-tint text-seller" : "text-ink hover:bg-surface-2"}`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <span className="ml-auto flex items-center gap-4">
            {setup?.signedIn && (
              <button type="button" className="text-sm text-muted underline" onClick={async () => { await fetch("/api/setu/auth/logout", { method: "POST" }); window.location.href = "/setu/sign-in"; }}>Sign out</button>
            )}
            <Link href="/" className="text-sm text-muted underline">Browser demo</Link>
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-6">
        <h1 className="font-display text-3xl font-bold">{title}</h1>
        {setup && !setup.database && (
          <p role="status" className="mt-4 rounded-xl border border-attention-edge bg-attention px-4 py-3 text-attention-ink">
            Database not set: add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to the server&apos;s environment. The browser demo works without it.
          </p>
        )}
        {setup?.database && !setup.callServer && (
          <p role="status" className="mt-4 rounded-xl border border-attention-edge bg-attention px-4 py-3 text-attention-ink">
            Call server not set: add CALL_SERVER_URL and WEBHOOK_SECRET to start phone calls.
          </p>
        )}
        <div className="mt-6">{children}</div>
      </main>
    </div>
  );
}

export function ErrorLine({ text }: { text: string | null }) {
  if (!text) return null;
  return <p role="alert" className="mt-3 rounded-[10px] border border-bad-edge bg-bad px-3 py-2 text-sm text-bad-ink">{text}</p>;
}
