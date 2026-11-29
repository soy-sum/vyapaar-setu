"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EMPTY_SETTINGS, loadSettings, saveSettings, settingsHeaders, type ClientSettings } from "@/lib/client-settings";
import { createEmptyDeal } from "@/lib/deal/state";
import type { Party } from "@/lib/deal/types";
import { LANGUAGES, type LanguageCode } from "@/lib/languages";
import { Captions } from "./Captions";
import { DealCard } from "./DealCard";
import { FloorNudge } from "./FloorNudge";
import { KeyBanner, type Mode } from "./KeyBanner";
import { ReadBack } from "./ReadBack";
import { SettingsPanel } from "./SettingsPanel";
import { TalkButton } from "./TalkButton";
import { WhatsAppMock } from "./WhatsAppMock";

const SIDES: { party: Party; title: string; place: string }[] = [
  { party: "seller", title: "Seller", place: "Electrode maker, Ludhiana" },
  { party: "buyer", title: "Buyer", place: "Distributor, Tamil Nadu" },
];

export function SplitCallScreen() {
  const [mode, setMode] = useState<Mode>("checking");
  const [settings, setSettings] = useState<ClientSettings>(EMPTY_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [languages, setLanguages] = useState<Record<Party, LanguageCode>>({ seller: "hi-IN", buyer: "ta-IN" });
  const [notice, setNotice] = useState<{ party: Party; text: string } | null>(null);
  const [storageBlocked, setStorageBlocked] = useState(false);
  const [deal] = useState(createEmptyDeal);
  const latestCheck = useRef(0);

  const checkMode = useCallback(async (current: ClientSettings) => {
    const check = ++latestCheck.current;
    let next: Mode = "offline";
    try {
      const response = await fetch("/api/health", { headers: settingsHeaders(current) });
      if (response.ok) next = (await response.json()).mode === "live" ? "live" : "no-key";
    } catch {
      // Stays "offline".
    }
    if (check === latestCheck.current) setMode(next);
  }, []);

  useEffect(() => {
    const saved = loadSettings();
    setSettings(saved);
    void checkMode(saved);
  }, [checkMode]);

  function handleSave(next: ClientSettings) {
    setSettings(next);
    setStorageBlocked(!saveSettings(next));
    setSettingsOpen(false);
    setNotice(null);
    void checkMode(next);
  }

  function handleTalk(party: Party) {
    const text =
      mode === "live"
        ? "Voice is not built yet. It arrives in the next step."
        : mode === "no-key"
          ? "API key not set. Add keys in Settings to talk."
          : "Not connected yet. Please wait a moment or reload.";
    setNotice({ party, text });
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between gap-4 bg-ink px-4 py-3 text-white sm:px-6">
        <div>
          <h1 className="text-xl font-semibold">Vyapaar Setu</h1>
          <p className="text-sm text-white/75">Each side speaks their own language</p>
        </div>
        <button type="button" onClick={() => setSettingsOpen(true)} className="rounded-lg border border-white/40 px-4 py-2 text-sm font-semibold">
          Settings
        </button>
      </header>
      <KeyBanner mode={mode} onOpenSettings={() => setSettingsOpen(true)} />
      {storageBlocked && (
        <p role="status" className="bg-notice px-4 pb-2 text-sm text-notice-ink sm:px-6">
          This browser blocked storage, so your keys last only until you reload.
        </p>
      )}

      <main className="grid flex-1 grid-cols-1 gap-px bg-line md:grid-cols-2">
        {SIDES.map(({ party, title, place }) => (
          <section
            key={party}
            aria-labelledby={`${party}-title`}
            className={`flex min-w-0 flex-col gap-4 border-t-4 p-4 sm:p-6 ${
              party === "seller" ? "border-seller bg-seller-soft" : "border-buyer bg-buyer-soft"
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id={`${party}-title`} className={`text-lg font-semibold ${party === "seller" ? "text-seller" : "text-buyer"}`}>
                  {title}
                </h2>
                <p className="text-sm text-muted">{place}</p>
              </div>
              <label className="text-sm text-muted">
                <span className="sr-only">{title} language</span>
                <select
                  value={languages[party]}
                  onChange={(event) =>
                    setLanguages((current) => ({ ...current, [party]: event.target.value as LanguageCode }))
                  }
                  className="rounded-lg border border-line bg-white px-3 py-2 text-base text-ink"
                >
                  {LANGUAGES.map(({ code, name, native }) => (
                    <option key={code} value={code}>
                      {name === native ? name : `${native} (${name})`}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <Captions />
            {party === "seller" && (
              <>
                <FloorNudge />
                <DealCard deal={deal} />
              </>
            )}
            {party === "buyer" && <WhatsAppMock />}
            <ReadBack />

            <div>
              <TalkButton party={party} language={languages[party]} onPress={() => handleTalk(party)} />
              <p role="status" className="mt-2 min-h-5 text-center text-sm text-muted">
                {notice?.party === party ? notice.text : ""}
              </p>
            </div>
          </section>
        ))}
      </main>

      {settingsOpen && (
        <SettingsPanel settings={settings} onSave={handleSave} onClose={() => setSettingsOpen(false)} />
      )}
    </div>
  );
}
