"use client";

import { useCallback, useEffect, useState } from "react";
import { CATALOGUE } from "@/lib/catalogue";
import { formatINR } from "@/lib/deal/format";
import { api, problem } from "@/lib/finale/client";
import type { Product } from "@/lib/finale/db";
import { LockIcon, PRIMARY, SECONDARY } from "../Icons";
import { CARD, ErrorLine, INPUT, LABEL, SetuShell } from "./SetuShell";

type Draft = { product: string; unit: "box" | "kg"; floor_price: string; list_price: string; box_weight_kg: string; hsn_code: string; gst_rate: string };
const EMPTY: Draft = { product: CATALOGUE[0].id, unit: "box", floor_price: "", list_price: "", box_weight_kg: "20", hsn_code: "8311", gst_rate: "" };

const rupees = (paise: number | null) => (paise === null ? "" : String(paise / 100));

function body(draft: Draft) {
  const item = CATALOGUE.find((c) => c.id === draft.product)!;
  return { name: item.grade, size_grade: String(item.sizeMm), unit: draft.unit, floor_price: draft.floor_price, list_price: draft.list_price, box_weight_kg: draft.box_weight_kg, hsn_code: draft.hsn_code, gst_rate: draft.gst_rate };
}

function Fields({ draft, set, idPrefix, fixedProduct }: { draft: Draft; set: (d: Draft) => void; idPrefix: string; fixedProduct?: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-4">
      <div>
        <label className={LABEL} htmlFor={`${idPrefix}-product`}>Product and size</label>
        <select id={`${idPrefix}-product`} disabled={fixedProduct} className={INPUT} value={draft.product} onChange={(e) => set({ ...draft, product: e.target.value })}>
          {CATALOGUE.map((c) => <option key={c.id} value={c.id}>{c.grade} {c.sizeMm} mm</option>)}
        </select>
      </div>
      <div>
        <label className={LABEL} htmlFor={`${idPrefix}-unit`}>Selling unit</label>
        <select id={`${idPrefix}-unit`} className={INPUT} value={draft.unit} onChange={(e) => set({ ...draft, unit: e.target.value as "box" | "kg" })}>
          <option value="box">per box</option>
          <option value="kg">per kg</option>
        </select>
      </div>
      <div>
        <label className={LABEL} htmlFor={`${idPrefix}-floor`}>Lowest price ₹ <LockIcon className="inline size-3.5" /></label>
        <input id={`${idPrefix}-floor`} inputMode="decimal" className={INPUT} value={draft.floor_price} onChange={(e) => set({ ...draft, floor_price: e.target.value })} />
      </div>
      <div>
        <label className={LABEL} htmlFor={`${idPrefix}-list`}>List price ₹ (optional)</label>
        <input id={`${idPrefix}-list`} inputMode="decimal" className={INPUT} value={draft.list_price} onChange={(e) => set({ ...draft, list_price: e.target.value })} />
      </div>
      <div>
        <label className={LABEL} htmlFor={`${idPrefix}-kg`}>Box weight kg</label>
        <input id={`${idPrefix}-kg`} inputMode="decimal" className={INPUT} value={draft.box_weight_kg} onChange={(e) => set({ ...draft, box_weight_kg: e.target.value })} />
      </div>
      <div>
        <label className={LABEL} htmlFor={`${idPrefix}-hsn`}>HSN code (for bills)</label>
        <input id={`${idPrefix}-hsn`} inputMode="numeric" className={INPUT} value={draft.hsn_code} onChange={(e) => set({ ...draft, hsn_code: e.target.value })} />
      </div>
      <div>
        <label className={LABEL} htmlFor={`${idPrefix}-gst`}>GST rate</label>
        <select id={`${idPrefix}-gst`} className={INPUT} value={draft.gst_rate} onChange={(e) => set({ ...draft, gst_rate: e.target.value })}>
          <option value="">Your default</option>
          {[0, 5, 12, 18, 28].map((rate) => <option key={rate} value={String(rate)}>{rate}%</option>)}
        </select>
      </div>
    </div>
  );
}

function Row({ product, onChanged }: { product: Product; onChanged: () => void }) {
  const id = CATALOGUE.find((c) => c.grade === product.name && String(c.sizeMm) === product.size_grade)?.id ?? CATALOGUE[0].id;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!draft) {
    return (
      <li className="flex flex-wrap items-center gap-x-5 gap-y-1 py-3 tabular-nums">
        <span className="font-semibold">{product.name} {product.size_grade} mm</span>
        <span>per {product.unit}</span>
        <span className="flex items-center gap-1 text-attention-ink"><LockIcon className="size-4" />lowest {formatINR(product.floor_price_paise / 100)}</span>
        {product.list_price_paise !== null && <span className="text-muted">list {formatINR(product.list_price_paise / 100)}</span>}
        {product.box_weight_kg !== null && <span className="text-muted">{product.box_weight_kg} kg / box</span>}
        <span className={product.hsn_code ? "text-muted" : "text-attention-ink"}>{product.hsn_code ? `HSN ${product.hsn_code}` : "HSN not set"}</span>
        {product.gst_rate != null && <span className="text-muted">GST {product.gst_rate}%</span>}
        <button type="button" className={`${SECONDARY} ml-auto`} onClick={() => setDraft({ product: id, unit: product.unit, floor_price: rupees(product.floor_price_paise), list_price: rupees(product.list_price_paise), box_weight_kg: product.box_weight_kg === null ? "" : String(product.box_weight_kg), hsn_code: product.hsn_code ?? "", gst_rate: product.gst_rate == null ? "" : String(product.gst_rate) })}>Edit</button>
      </li>
    );
  }
  return (
    <li className="py-3">
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const r = await api<Product>(`/products/${product.id}`, { method: "PATCH", body: body(draft) });
          if (r.ok) { setDraft(null); onChanged(); } else setError(problem(r));
        }}
      >
        <Fields draft={draft} set={setDraft} idPrefix={`p-${product.id}`} fixedProduct />
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="submit" className={PRIMARY}>Save</button>
          <button type="button" className={SECONDARY} onClick={() => setDraft(null)}>Cancel</button>
          <button
            type="button"
            className={`${SECONDARY} ml-auto text-bad-ink`}
            onClick={async () => {
              const r = await api(`/products/${product.id}`, { method: "DELETE" });
              if (r.ok) onChanged(); else setError(problem(r));
            }}
          >
            Remove
          </button>
        </div>
        <ErrorLine text={error} />
      </form>
    </li>
  );
}

export function CataloguePage() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [formError, setFormError] = useState<string | null>(null);
  const load = useCallback(() => api<Product[]>("/products").then((r) => (r.ok ? setProducts(r.data) : setError(problem(r)))), []);
  useEffect(() => { void load(); }, [load]);

  return (
    <SetuShell title="Products">
      <div className="grid gap-5">
        <section className={CARD}>
          <h2 className="font-display text-xl font-bold">Your products</h2>
          <p className="mt-1 flex items-center gap-1 text-sm text-muted"><LockIcon className="size-4" />Lowest prices are yours only. On a call Setu warns you privately; the buyer never hears them.</p>
          <ErrorLine text={error} />
          {products?.length === 0 && <p className="mt-3 text-muted">No products yet.</p>}
          <ul className="mt-2 divide-y divide-line-soft">
            {products?.map((p) => <Row key={p.id} product={p} onChanged={() => void load()} />)}
          </ul>
        </section>
        <form
          className={CARD}
          onSubmit={async (event) => {
            event.preventDefault();
            const r = await api<Product>("/products", { method: "POST", body: body(draft) });
            if (r.ok) { setDraft(EMPTY); setFormError(null); void load(); } else setFormError(r.status === 502 ? "That product and unit may already be in your catalogue." : problem(r));
          }}
        >
          <h2 className="font-display text-xl font-bold">Add a product</h2>
          <p className="mt-1 text-sm text-muted">Setu understands these electrodes on a call for now.</p>
          <div className="mt-4"><Fields draft={draft} set={setDraft} idPrefix="new" /></div>
          <button type="submit" className={`${PRIMARY} mt-4`}>Add product</button>
          <ErrorLine text={formError} />
        </form>
      </div>
    </SetuShell>
  );
}
