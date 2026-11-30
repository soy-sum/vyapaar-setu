"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EMPTY_SETTINGS, loadSettings, saveSettings, settingsHeaders, type ClientSettings } from "@/lib/client-settings";
import { speak } from "@/lib/call/speech";
import { useCall } from "@/lib/call/useCall";
import { canApprove } from "@/lib/deal/state";
import { buildQuotation, type Quotation } from "@/lib/deal/quotation";
import type { Party } from "@/lib/deal/types";
import { LANGUAGES, type LanguageCode } from "@/lib/languages";
import { SAMPLE_LANGUAGES } from "@/lib/sample-deal/script";
import { useSampleDeal } from "@/lib/sample-deal/useSampleDeal";
import { Captions } from "./Captions";
import { DealCard } from "./DealCard";
import { FloorNudge } from "./FloorNudge";
import { KeyBanner, type Mode } from "./KeyBanner";
import { ApproveButton, ReadBack } from "./ReadBack";
import { SettingsPanel } from "./SettingsPanel";
import { StatusStrip } from "./StatusStrip";
import { TalkButton, type TalkState } from "./TalkButton";
import { WhatsAppMock } from "./WhatsAppMock";

const SIDES: { party: Party; title: string; place: string }[] = [
  { party: "seller", title: "Seller", place: "Electrode maker, Ludhiana" },
  { party: "buyer", title: "Buyer", place: "Distributor, Tamil Nadu" },
];

export function SplitCallScreen() {
  const [mode, setMode] = useState<Mode>("checking");
  const [settings, setSettings] = useState<ClientSettings>(EMPTY_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chosen, setChosen] = useState<Record<Party, LanguageCode>>({ seller: "hi-IN", buyer: "ta-IN" });
  const [sampleOn, setSampleOn] = useState(false);
  const [notice, setNotice] = useState<{ party: Party; text: string } | null>(null);
  const [storageBlocked, setStorageBlocked] = useState(false);
  const [quotation, setQuotation] = useState<Quotation | null>(null);
  const languages = sampleOn ? SAMPLE_LANGUAGES : chosen;
  const call = useCall(languages, speak);
  const sample = useSampleDeal(call);
  const { deal } = call;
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

  function startSample() {
    setNotice(null);
    setQuotation(null);
    setSampleOn(true);
    sample.start();
  }

  function exitSample() {
    setQuotation(null);
    setSampleOn(false);
    sample.exit();
  }

  function approve() {
    setQuotation(buildQuotation(deal, call.confirmedAt ?? Date.now()));
  }

  function talkState(party: Party): TalkState {
    const { status } = call;
    if (status.kind === "listening" && status.party === party) return "listening";
    if (!sampleOn) return "normal";
    return sample.nextSide === party ? "next" : "waiting";
  }

  function talkNote(party: Party): string {
    if (!sampleOn) return "Hold to talk";
    return { listening: "Speaking…", next: "Press to play this side", waiting: "Waiting", normal: "" }[talkState(party)];
  }

  function handleTalk(party: Party) {
    if (sampleOn) {
      void sample.press(party);
      return;
    }
    const text =
      mode === "live"
        ? "Voice is not built yet. It arrives in the next step."
        : mode === "no-key"
          ? "Live voice needs an API key. Add it in Settings, or try the sample deal."
          : "Not connected yet. Please wait a moment or reload.";
    setNotice({ party, text });
  }

  return (
    <div className="flex min-h-dvh flex-col md:h-dvh md:min-h-[42rem]">
      <header className="flex items-center justify-between gap-4 bg-ink px-4 py-3 text-white sm:px-6">
        <div>
          <h1 className="text-xl font-semibold">Vyapaar Setu</h1>
          <p className="text-sm text-white/75">Each side speaks their own language</p>
        </div>
        <button type="button" onClick={() => setSettingsOpen(true)} className="rounded-lg border border-white/40 px-4 py-2 text-sm font-semibold">
          Settings
        </button>
      </header>
      <KeyBanner
        mode={mode}
        sample={sampleOn}
        onOpenSettings={() => setSettingsOpen(true)}
        onStartSample={startSample}
        onExitSample={exitSample}
      />
      {storageBlocked && (
        <p role="status" className="bg-notice px-4 pb-2 text-sm text-notice-ink sm:px-6">
          This browser blocked storage, so your keys last only until you reload.
        </p>
      )}

      <main className="grid flex-1 grid-cols-1 gap-px bg-line md:min-h-0 md:grid-cols-2">
        {SIDES.map(({ party, title, place }) => (
          <section
            key={party}
            aria-labelledby={`${party}-title`}
            className={`flex min-w-0 flex-col gap-3 border-t-4 p-4 sm:px-6 md:min-h-0 ${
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
                  disabled={sampleOn}
                  title={sampleOn ? "The sample deal is in Hindi and Tamil" : undefined}
                  onChange={(event) =>
                    setChosen((current) => ({ ...current, [party]: event.target.value as LanguageCode }))
                  }
                  className="rounded-lg border border-line bg-white px-3 py-2 text-base text-ink disabled:opacity-70"
                >
                  {LANGUAGES.map(({ code, name, native }) => (
                    <option key={code} value={code}>
                      {name === native ? name : `${native} (${name})`}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <Captions party={party} captions={call.captions[party]} />
            {party === "seller" && <FloorNudge deal={deal} language={languages.seller} />}
            <ReadBack deal={deal} party={party} language={languages[party]} />
            {party === "seller" && (
              <div className="md:min-h-0 md:overflow-y-auto">
                <DealCard deal={deal} language={languages.seller} />
              </div>
            )}

            <div className="mt-auto shrink-0 pt-1">
              {party === "seller" && canApprove(deal) ? (
                <ApproveButton language={languages.seller} onApprove={approve} />
              ) : (
                <TalkButton
                  party={party}
                  language={languages[party]}
                  state={talkState(party)}
                  note={talkNote(party)}
                  onPress={() => handleTalk(party)}
                />
              )}
              {(call.hint?.party === party || notice?.party === party) && (
                <p role="status" className="mx-auto mt-2 w-fit rounded-full bg-notice px-4 py-1 text-center text-sm font-semibold text-notice-ink">
                  {call.hint?.party === party ? call.hint.text : notice?.text}
                </p>
              )}
            </div>
          </section>
        ))}
      </main>

      <StatusStrip
        status={call.status}
        next={sample.nextSide}
        finished={sample.finished}
        silentLanguages={call.silentLanguages}
        onSkip={sampleOn ? sample.skip : null}
        onAgree={sampleOn && sample.agreeing ? sample.agree : null}
      />

      {quotation && (
        <WhatsAppMock
          quotation={quotation}
          transcript={call.transcript}
          languages={languages}
          onClose={() => setQuotation(null)}
        />
      )}
      {settingsOpen && (
        <SettingsPanel settings={settings} onSave={handleSave} onClose={() => setSettingsOpen(false)} />
      )}
    </div>
  );
}
