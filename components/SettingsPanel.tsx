"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { EMPTY_SETTINGS, type ClientSettings } from "@/lib/client-settings";
import { CATALOGUE } from "@/lib/catalogue";
import type { Floors } from "@/lib/deal/types";
import { floorInputs, readFloors } from "@/lib/floor-settings";
import { DEFAULT_MODELS, LLM_PROVIDERS, providerFromKey, type LlmProviderName } from "@/lib/llm-providers";

const FIELD = "mt-1 w-full rounded-[10px] border border-line bg-surface px-3 py-2 font-normal disabled:bg-page disabled:text-muted";
const HINT = "mt-1 block text-sm font-normal text-muted";

interface Props {
  settings: ClientSettings;
  /** Keys already set on the server, which are always used first. */
  server: { sarvam: boolean; llm: boolean };
  /** The seller's lowest prices, or null when the buyer is logged in. */
  floors: Floors | null;
  onSave: (settings: ClientSettings, floors: Floors | null) => void;
  onClose: () => void;
}

const NAMES: Record<LlmProviderName, string> = { gemini: "Gemini", openai: "OpenAI", anthropic: "Anthropic" };

export function SettingsPanel({ settings, server, floors, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(settings);
  const [lowest, setLowest] = useState(() => floorInputs(floors));
  const [show, setShow] = useState(false);
  const set = (patch: Partial<ClientSettings>) => setDraft((current) => ({ ...current, ...patch }));

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  const key = draft.llmKey.trim();
  const detected = providerFromKey(key);
  const provider = LLM_PROVIDERS.find((name) => name === draft.llmProvider) ?? detected;
  const defaultModel = provider ? DEFAULT_MODELS[provider] : undefined;
  const unknownKey = key !== "" && !draft.llmProvider && !detected;
  const mismatch = detected !== null && provider !== null && provider !== detected;
  const modelMissing = key !== "" && provider !== null && !defaultModel && !draft.llmModel.trim();
  const type = show ? "text" : "password";

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="settings-title"
      className="m-auto max-h-[90dvh] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl bg-surface p-6 text-ink backdrop:bg-ink/50"
    >
      <form
        className="space-y-4"
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(draft, floors && readFloors(lowest));
        }}
      >
        <div>
          <h2 id="settings-title" className="font-display text-xl font-bold">Settings</h2>
          <p className="mt-1 text-sm text-muted">
            Your keys stay in this browser and are sent only to this app&apos;s server, which passes them to Sarvam and your LLM provider.
          </p>
        </div>

        <label className="block text-sm font-semibold">
          Sarvam API key
          <input type={type} autoComplete="off" spellCheck={false} disabled={server.sarvam} className={FIELD} value={draft.sarvamKey} onChange={(e) => set({ sarvamKey: e.target.value })} />
          {server.sarvam && <span className={HINT}>Already set on the server. Nothing needed here.</span>}
        </label>

        <label className="block text-sm font-semibold">
          LLM API key
          <input type={type} autoComplete="off" spellCheck={false} disabled={server.llm} className={FIELD} value={draft.llmKey} onChange={(e) => set({ llmKey: e.target.value })} />
          {server.llm && <span className={HINT}>Already set on the server. Nothing needed here.</span>}
          {unknownKey && <span className={HINT}>We cannot tell whose key this is. Choose the provider below.</span>}
        </label>

        {!server.llm && (
          <>
            <label className="block text-sm font-semibold">
              LLM provider
              <select className={FIELD} value={draft.llmProvider} onChange={(e) => set({ llmProvider: e.target.value })}>
                <option value="">{detected ? `From the key: ${NAMES[detected]}` : "From the key"}</option>
                {LLM_PROVIDERS.map((name) => (
                  <option key={name} value={name}>{NAMES[name]}</option>
                ))}
              </select>
              {mismatch && <span className={HINT}>This looks like a key for {NAMES[detected!]}. It will be sent to {NAMES[provider!]}.</span>}
            </label>
            <label className="block text-sm font-semibold">
              LLM model
              <input type="text" autoComplete="off" spellCheck={false} placeholder={defaultModel ?? ""} className={FIELD} value={draft.llmModel} onChange={(e) => set({ llmModel: e.target.value })} />
              {defaultModel && <span className={HINT}>Leave empty to use {defaultModel}.</span>}
              {modelMissing && <span className={HINT}>Enter a model name to use {NAMES[provider!]}.</span>}
            </label>
          </>
        )}

        {!(server.sarvam && server.llm) && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
            Show keys
          </label>
        )}

        {floors && (
          <fieldset className="border-t border-line pt-4">
            <legend className="sr-only">Your lowest prices</legend>
            <p className="text-sm font-semibold">Your lowest prices (seller only)</p>
            <p className="mt-1 text-sm text-muted">
              Setu asks you before you accept less. They stay in this browser, are never sent anywhere or shown to the buyer, and apply from the next live call.
            </p>
            <div className="mt-3 grid grid-cols-[1fr_7rem_7rem] items-center gap-2 text-sm">
              <span />
              <span className="text-muted">₹ per box</span>
              <span className="text-muted">₹ per kg</span>
              {CATALOGUE.map((item) => (
                <Fragment key={item.id}>
                  <span>{item.grade} · {item.sizeMm} mm</span>
                  {(["per_box", "per_kg"] as const).map((unit) => (
                    <input
                      key={unit}
                      type="number"
                      min="0.01"
                      step="any"
                      inputMode="decimal"
                      aria-label={`Lowest price for ${item.grade} ${item.sizeMm} mm ${unit.replace("_", " ")}`}
                      placeholder={String(unit === "per_box" ? item.floorPerBox : item.floorPerKg)}
                      value={lowest[`${item.id}|${unit}`] ?? ""}
                      onChange={(e) => setLowest((current) => ({ ...current, [`${item.id}|${unit}`]: e.target.value }))}
                      className={`${FIELD} mt-0`}
                    />
                  ))}
                </Fragment>
              ))}
            </div>
          </fieldset>
        )}

        <div className="flex flex-wrap justify-between gap-2 pt-2">
          <button type="button" onClick={() => onSave(EMPTY_SETTINGS, floors)} className="rounded-[10px] px-3 py-2 text-sm text-muted underline">
            Clear keys
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={() => dialog.current?.close()} className="rounded-[10px] border border-line min-h-11 px-4 py-2 font-semibold">
              Cancel
            </button>
            <button type="submit" className="rounded-[10px] bg-seller hover:bg-seller-hover min-h-11 px-4 py-2 font-semibold text-white">
              Save
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
