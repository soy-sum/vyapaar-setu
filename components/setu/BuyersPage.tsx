"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, problem } from "@/lib/finale/client";
import type { Buyer, Seller } from "@/lib/finale/db";
import { STATES } from "@/lib/finale/gst";
import { LANGUAGES, type LanguageCode } from "@/lib/languages";
import { Chip, PRIMARY, SECONDARY } from "../Icons";
import { CARD, ErrorLine, INPUT, LABEL, SetuShell } from "./SetuShell";

export function LanguageSelect({ id, value, onChange }: { id: string; value: LanguageCode; onChange: (code: LanguageCode) => void }) {
  return (
    <select id={id} className={INPUT} value={value} onChange={(e) => onChange(e.target.value as LanguageCode)}>
      {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.native} · {l.name}</option>)}
    </select>
  );
}

export const languageName = (code: string) => LANGUAGES.find((l) => l.code === code)?.name ?? code;

/** The state decides IGST (different states) or CGST + SGST (same state) on bills. */
export function StateSelect({ id, value, onChange }: { id: string; value: string; onChange: (state: string) => void }) {
  return (
    <select id={id} className={INPUT} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Not set</option>
      {STATES.map((state) => <option key={state} value={state}>{state}</option>)}
    </select>
  );
}

export function Profile() {
  const [seller, setSeller] = useState<Seller | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void api<Seller>("/profile").then((r) => (r.ok ? setSeller(r.data) : setError(problem(r))));
  }, []);
  if (!seller) return <section className={CARD}><h2 className="font-display text-xl font-bold">Your profile</h2><ErrorLine text={error} /></section>;

  return (
    <form
      className={CARD}
      onSubmit={async (event) => {
        event.preventDefault();
        setSaved(false);
        const r = await api<Seller>("/profile", {
          method: "PATCH",
          body: {
            name: seller.name, phone: seller.phone ?? "", language: seller.language, state: seller.state ?? "", city: seller.city ?? "",
            business_name: seller.business_name ?? "", gstin: seller.gstin ?? "", certifications: seller.certifications ?? "",
            bill_type: seller.bill_type ?? "estimate", default_gst_rate: seller.default_gst_rate ?? 18,
            default_freight_payer: seller.default_freight_payer ?? "buyer", default_validity_days: seller.default_validity_days ?? 7,
          },
        });
        if (r.ok) { setSeller(r.data); setError(null); setSaved(true); } else setError(problem(r));
      }}
    >
      <h2 className="font-display text-xl font-bold">Your profile</h2>
      <p className="mt-1 text-sm text-muted">Setu rings this number first, and speaks to you in this language.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div><label className={LABEL} htmlFor="s-name">Name</label><input id="s-name" className={INPUT} value={seller.name} onChange={(e) => setSeller({ ...seller, name: e.target.value })} /></div>
        <div><label className={LABEL} htmlFor="s-phone">Phone</label><input id="s-phone" inputMode="tel" placeholder="+91…" className={INPUT} value={seller.phone ?? ""} onChange={(e) => setSeller({ ...seller, phone: e.target.value })} /></div>
        <div><label className={LABEL} htmlFor="s-lang">Language</label><LanguageSelect id="s-lang" value={seller.language} onChange={(language) => setSeller({ ...seller, language })} /></div>
      </div>

      <h3 className="mt-6 font-display text-lg font-bold">Your business (for bills)</h3>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        <div><label className={LABEL} htmlFor="s-business">Business name</label><input id="s-business" className={INPUT} value={seller.business_name ?? ""} onChange={(e) => setSeller({ ...seller, business_name: e.target.value })} /></div>
        <div><label className={LABEL} htmlFor="s-city">City</label><input id="s-city" className={INPUT} value={seller.city ?? ""} onChange={(e) => setSeller({ ...seller, city: e.target.value })} /></div>
        <div><label className={LABEL} htmlFor="s-state">State (for GST)</label><StateSelect id="s-state" value={seller.state ?? ""} onChange={(state) => setSeller({ ...seller, state: state || null })} /></div>
        <div><label className={LABEL} htmlFor="s-gstin">GSTIN</label><input id="s-gstin" className={`${INPUT} uppercase`} maxLength={15} placeholder="03ABCDE1234F1Z5" value={seller.gstin ?? ""} onChange={(e) => setSeller({ ...seller, gstin: e.target.value })} /></div>
        <div>
          <label className={LABEL} htmlFor="s-bill">Bill you send</label>
          <select id="s-bill" className={INPUT} value={seller.bill_type ?? "estimate"} onChange={(e) => setSeller({ ...seller, bill_type: e.target.value as "tax_invoice" | "estimate" })}>
            <option value="tax_invoice">Proforma invoice (GST registered)</option>
            <option value="estimate">Estimate</option>
          </select>
        </div>
        <div><label className={LABEL} htmlFor="s-cert">Certifications (optional)</label><input id="s-cert" className={INPUT} placeholder="ISO 9001, BIS" value={seller.certifications ?? ""} onChange={(e) => setSeller({ ...seller, certifications: e.target.value })} /></div>
      </div>

      <h3 className="mt-6 font-display text-lg font-bold">On calls, unless you say otherwise</h3>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        <div>
          <label className={LABEL} htmlFor="s-freight">Freight paid by</label>
          <select id="s-freight" className={INPUT} value={seller.default_freight_payer ?? "buyer"} onChange={(e) => setSeller({ ...seller, default_freight_payer: e.target.value as "buyer" | "seller" })}>
            <option value="buyer">The buyer</option>
            <option value="seller">You</option>
          </select>
        </div>
        <div><label className={LABEL} htmlFor="s-valid">Quote valid for (days)</label><input id="s-valid" inputMode="numeric" className={INPUT} value={String(seller.default_validity_days ?? 7)} onChange={(e) => setSeller({ ...seller, default_validity_days: Number(e.target.value) || 0 })} /></div>
        <div>
          <label className={LABEL} htmlFor="s-gst">GST rate (products without their own)</label>
          <select id="s-gst" className={INPUT} value={String(seller.default_gst_rate ?? 18)} onChange={(e) => setSeller({ ...seller, default_gst_rate: Number(e.target.value) })}>
            {[0, 5, 12, 18, 28].map((rate) => <option key={rate} value={String(rate)}>{rate}%</option>)}
          </select>
        </div>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button type="submit" className={SECONDARY}>Save profile</button>
        {saved && <Chip tone="good">Saved</Chip>}
      </div>
      <ErrorLine text={error} />
    </form>
  );
}

export function BuyersPage() {
  const [buyers, setBuyers] = useState<Buyer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", phone: "", language: "bn-IN" as LanguageCode, city: "", state: "" });
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(() => api<Buyer[]>("/buyers").then((r) => (r.ok ? setBuyers(r.data) : setError(problem(r)))), []);
  useEffect(() => { void load(); }, [load]);

  return (
    <SetuShell title="Buyers">
      <div className="grid gap-5">
        <section className={CARD}>
          <h2 className="font-display text-xl font-bold">Your buyers</h2>
          <ErrorLine text={error} />
          {buyers?.length === 0 && <p className="mt-3 text-muted">No buyers yet. Add one below.</p>}
          <ul className="mt-3 divide-y divide-line-soft">
            {buyers?.map((buyer) => (
              <li key={buyer.id}>
                <Link href={`/setu/buyers/${buyer.id}`} className="flex flex-wrap items-center gap-3 py-3 hover:bg-surface-2">
                  <span className="font-semibold">{buyer.name}</span>
                  <span className="text-muted tabular-nums">{buyer.phone}</span>
                  <span className="text-muted">{languageName(buyer.language)}{buyer.language_confirmed ? " · confirmed on a call" : ""}</span>
                  <span className="ml-auto font-semibold text-seller">Open →</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <form
          className={CARD}
          onSubmit={async (event) => {
            event.preventDefault();
            const r = await api<Buyer>("/buyers", { method: "POST", body: form });
            if (r.ok) { setForm({ name: "", phone: "", language: form.language, city: "", state: "" }); setFormError(null); void load(); } else setFormError(problem(r));
          }}
        >
          <h2 className="font-display text-xl font-bold">Add a buyer</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div><label className={LABEL} htmlFor="b-name">Name</label><input id="b-name" className={INPUT} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div><label className={LABEL} htmlFor="b-phone">Phone</label><input id="b-phone" inputMode="tel" placeholder="+91…" className={INPUT} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            <div><label className={LABEL} htmlFor="b-lang">Preferred language</label><LanguageSelect id="b-lang" value={form.language} onChange={(language) => setForm({ ...form, language })} /></div>
            <div><label className={LABEL} htmlFor="b-city">City (default delivery place)</label><input id="b-city" className={INPUT} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></div>
            <div><label className={LABEL} htmlFor="b-state">State (for GST)</label><StateSelect id="b-state" value={form.state} onChange={(state) => setForm({ ...form, state })} /></div>
          </div>
          <button type="submit" className={`${PRIMARY} mt-4`}>Add buyer</button>
          <ErrorLine text={formError} />
        </form>
      </div>
    </SetuShell>
  );
}
