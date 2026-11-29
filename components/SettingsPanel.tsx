"use client";

import { useEffect, useRef, useState } from "react";
import { EMPTY_SETTINGS, type ClientSettings } from "@/lib/client-settings";
import { LLM_PROVIDERS } from "@/lib/llm-providers";

const FIELD = "mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 font-normal";

interface Props {
  settings: ClientSettings;
  onSave: (settings: ClientSettings) => void;
  onClose: () => void;
}

export function SettingsPanel({ settings, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(settings);
  const set = (patch: Partial<ClientSettings>) => setDraft((current) => ({ ...current, ...patch }));

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="settings-title"
      className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-2xl p-6 text-ink backdrop:bg-ink/50"
    >
      <form
        className="space-y-4"
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(draft);
        }}
      >
        <div>
          <h2 id="settings-title" className="text-xl font-semibold">Settings</h2>
          <p className="mt-1 text-sm text-muted">
            Keys stay in this browser and are sent only to this app&apos;s server. Keys set on the server are used first.
          </p>
        </div>
        <label className="block text-sm font-semibold">
          Sarvam API key
          <input type="password" autoComplete="off" className={FIELD} value={draft.sarvamKey} onChange={(e) => set({ sarvamKey: e.target.value })} />
        </label>
        <label className="block text-sm font-semibold">
          LLM provider
          <select className={FIELD} value={draft.llmProvider} onChange={(e) => set({ llmProvider: e.target.value })}>
            <option value="">Choose a provider</option>
            {LLM_PROVIDERS.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-semibold">
          LLM API key
          <input type="password" autoComplete="off" className={FIELD} value={draft.llmKey} onChange={(e) => set({ llmKey: e.target.value })} />
        </label>
        <label className="block text-sm font-semibold">
          LLM model
          <input type="text" autoComplete="off" spellCheck={false} className={FIELD} value={draft.llmModel} onChange={(e) => set({ llmModel: e.target.value })} />
        </label>
        <div className="flex flex-wrap justify-between gap-2 pt-2">
          <button type="button" onClick={() => onSave(EMPTY_SETTINGS)} className="rounded-lg px-3 py-2 text-sm text-muted underline">
            Clear keys
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={() => dialog.current?.close()} className="rounded-lg border border-line px-4 py-2 font-semibold">
              Cancel
            </button>
            <button type="submit" className="rounded-lg bg-seller px-4 py-2 font-semibold text-white">
              Save keys
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
