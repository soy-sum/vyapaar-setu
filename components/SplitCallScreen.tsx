"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EMPTY_SETTINGS, loadSettings, saveSettings, settingsHeaders, type ClientSettings } from "@/lib/client-settings";
import { skipSpeech, speak } from "@/lib/call/speech";
import { useLiveCall, useLiveVoice } from "@/lib/call/useLiveCall";
import { useCall } from "@/lib/call/useCall";
import { canApprove } from "@/lib/deal/state";
import { buildQuotation, type Quotation } from "@/lib/deal/quotation";
import type { Party } from "@/lib/deal/types";
import { TALK_KEYS, useTalkKeys } from "@/lib/call/useTalkKeys";
import { NEEDS_NATIVE_REVIEW } from "@/lib/i18n/setu-lines";
import { getLanguage, LANGUAGES, type LanguageCode } from "@/lib/languages";
import { SAMPLE_LANGUAGES } from "@/lib/sample-deal/script";
import { useSampleDeal } from "@/lib/sample-deal/useSampleDeal";
import { Captions } from "./Captions";
import { DebugPanel } from "./DebugPanel";
import { DealCard } from "./DealCard";
import { FloorNudge } from "./FloorNudge";
import { KeyBanner, type Mode } from "./KeyBanner";
import { MicHelp } from "./MicHelp";
import { ApproveButton, ReadBack } from "./ReadBack";
import { SettingsPanel } from "./SettingsPanel";
import { StatusStrip } from "./StatusStrip";
import { TalkButton, type TalkState } from "./TalkButton";
import { Toast, type ToastAction } from "./Toast";
import { WhatsAppMock } from "./WhatsAppMock";

const SIDES: { party: Party; title: string; place: string }[] = [
  { party: "seller", title: "Seller", place: "Electrode maker, Ludhiana" },
  { party: "buyer", title: "Buyer", place: "Distributor, Kolkata" },
];

const BROWSER_VOICE = { speak };

export function SplitCallScreen() {
  const [mode, setMode] = useState<Mode>("checking");
  const [settings, setSettings] = useState<ClientSettings>(EMPTY_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chosen, setChosen] = useState<Record<Party, LanguageCode>>({ seller: "hi-IN", buyer: "bn-IN" });
  const [sampleOn, setSampleOn] = useState(false);
  const [notice, setNotice] = useState<{ party: Party; text: string } | null>(null);
  const [storageBlocked, setStorageBlocked] = useState(false);
  const [quotation, setQuotation] = useState<Quotation | null>(null);
  const languages = sampleOn ? SAMPLE_LANGUAGES : chosen;
  const liveVoice = useLiveVoice(settings);
  const call = useCall(languages, sampleOn ? BROWSER_VOICE : liveVoice.voice);
  const sample = useSampleDeal(call);
  const live = useLiveCall(call, liveVoice, settings, languages);
  const { deal } = call;
  const [present, setPresent] = useState({ sarvam: false, llm: false });
  const [onServer, setOnServer] = useState({ sarvam: false, llm: false });
  const latestCheck = useRef(0);

  const checkMode = useCallback(async (current: ClientSettings) => {
    const check = ++latestCheck.current;
    let next: Mode = "offline";
    let health = { sarvam: false, llm: false, mode: "no_key", server: { sarvam: false, llm: false } };
    try {
      const response = await fetch("/api/health", { headers: settingsHeaders(current) });
      if (response.ok) {
        health = await response.json();
        next = health.mode === "live" ? "live" : "no_key";
      }
    } catch {
      // Stays "offline".
    }
    if (check !== latestCheck.current) return;
    setMode(next);
    setPresent({ sarvam: health.sarvam, llm: health.llm });
    setOnServer(health.server);
  }, []);

  useEffect(() => {
    const saved = loadSettings();
    setSettings(saved);
    void checkMode(saved);
  }, [checkMode]);

  function handleSave(next: ClientSettings) {
    if (live.inCall) live.end();
    setSettings(next);
    setStorageBlocked(!saveSettings(next));
    setSettingsOpen(false);
    setNotice(null);
    void checkMode(next);
  }

  function startSample() {
    setNotice(null);
    setQuotation(null);
    live.end();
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
    if (live.inCall) return live.busy || live.recording ? "waiting" : "normal";
    if (!sampleOn) return "normal";
    return sample.nextSide === party ? "next" : "waiting";
  }

  function talkNote(party: Party): string {
    if (live.inCall) return { listening: "Release to send", next: "", waiting: "Waiting", normal: `Hold to talk, or hold ${TALK_KEYS[party].label}` }[talkState(party)];
    if (!sampleOn) return mode === "live" ? "Press to start the call" : "Hold to talk";
    return { listening: "Speaking…", next: `Press to play this side (${TALK_KEYS[party].label})`, waiting: "Waiting", normal: "" }[talkState(party)];
  }

  function handleTalk(party: Party) {
    if (sampleOn) {
      void sample.press(party);
      return;
    }
    if (mode === "live") {
      setNotice(null);
      void live.start();
      return;
    }
    const text =
      mode === "no_key"
        ? "Live voice needs an API key. Add it in Settings, or try the sample deal."
        : "Not connected yet. Please wait a moment or reload.";
    setNotice({ party, text });
  }

  function chooseLanguage(party: Party, language: LanguageCode) {
    setChosen((current) => ({ ...current, [party]: language }));
    if (live.inCall) call.setHint({ party, text: `Setu now listens and speaks in ${getLanguage(language).name} here` });
  }

  useTalkKeys({
    enabled: (sampleOn || live.inCall) && !settingsOpen && quotation === null,
    down: (party) => {
      if (sampleOn) handleTalk(party);
      else if (talkState(party) === "normal" && !(party === "seller" && canApprove(deal))) void live.beginRecording(party);
    },
    up: (party) => live.endRecording(party),
  });

  function problemActions(): ToastAction[] {
    const trySample = { label: "Try the sample deal", onClick: startSample };
    switch (live.problem?.kind) {
      case "retry":
        return [{ label: "Try again", onClick: live.retry }];
      case "key":
        return [{ label: "Open Settings", onClick: () => setSettingsOpen(true) }, trySample];
      case "limit":
        return [trySample];
      default:
        return [];
    }
  }

  function guide(): string {
    const { status } = call;
    if (sampleOn) {
      if (sample.finished) return "Deal confirmed. The seller can approve and send the quotation.";
      const next = sample.nextSide;
      if (status.kind === "agreeing") return `Waiting for both to agree. Press the ${next ?? "highlighted"} button, or Start.`;
      return next ? `Press the ${next}'s talk button to continue.` : "Ready";
    }
    if (!live.inCall) return mode === "live" ? "Ready. Start the call when both sides are here." : "Ready";
    if (status.kind === "agreeing") {
      const waiting = (["seller", "buyer"] as const).filter((party) => !live.agreed[party]);
      return `Waiting for a yes from the ${waiting.join(" and the ")}. Hold to say it, or tap Start.`;
    }
    if (canApprove(deal)) return "Deal confirmed. The seller can approve and send the quotation.";
    if (deal.phase === "awaiting_confirmation") return "Both sides: say yes or no to the final terms.";
    return "Hold a talk button and speak.";
  }

  function stripActions() {
    const speaking = call.status.kind === "speaking";
    const skip = { label: "Skip this line", onClick: skipSpeech };
    if (sampleOn) {
      return [
        ...(sample.agreeing ? [{ label: "Start", onClick: sample.agree, primary: true }] : []),
        ...(sample.busy ? [skip] : []),
      ];
    }
    if (!live.inCall) return mode === "live" ? [{ label: "Start call", onClick: () => void live.start(), primary: true }] : [];
    const free = !live.busy && !live.recording;
    return [
      ...(!live.allAgreed && !live.recording ? [{ label: "Start", onClick: live.agree, primary: true }] : []),
      ...(speaking ? [skip] : []),
      ...(free && live.allAgreed && deal.phase === "negotiating" && deal.lines.length > 0
        ? [{ label: "Close deal", onClick: () => void live.closeDeal() }]
        : []),
      { label: "End call", onClick: live.end },
    ];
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
        present={present}
        limitReached={live.limitReached}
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
                  disabled={sampleOn || live.busy || live.recording !== null}
                  title={sampleOn ? "The sample deal is in Hindi and Bengali" : undefined}
                  onChange={(event) => chooseLanguage(party, event.target.value as LanguageCode)}
                  className="rounded-lg border border-line bg-white px-3 py-2 text-base text-ink disabled:opacity-70"
                >
                  {LANGUAGES.map(({ code, name, native }) => (
                    <option key={code} value={code}>
                      {name === native ? name : `${native} (${name})`}
                    </option>
                  ))}
                </select>
                {NEEDS_NATIVE_REVIEW.includes(languages[party]) && (
                  <span className="mt-1 block text-right text-xs">Best effort: wording not yet checked</span>
                )}
              </label>
            </div>

            <Captions party={party} captions={call.captions[party]} large={call.textOnly === party} />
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
                  hold={live.inCall ? { start: () => void live.beginRecording(party), stop: () => live.endRecording(party) } : undefined}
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

      {live.inCall && <DebugPanel timings={live.timings} />}
      <StatusStrip
        status={call.status}
        guide={guide()}
        silentLanguages={call.silentLanguages}
        latencyMs={live.inCall ? (live.timings.findLast((timing) => timing.firstAudioMs !== null)?.firstAudioMs ?? null) : null}
        actions={stripActions()}
      />

      {live.problem && <Toast text={live.problem.text} actions={problemActions()} onClose={live.dismissProblem} />}
      {live.micProblem && (
        <MicHelp
          problem={live.micProblem}
          onRetry={() => {
            live.closeMicHelp();
            if (!live.inCall) void live.start();
          }}
          onSample={startSample}
          onClose={live.closeMicHelp}
        />
      )}
      {quotation && (
        <WhatsAppMock
          quotation={quotation}
          transcript={call.transcript}
          languages={languages}
          onClose={() => setQuotation(null)}
        />
      )}
      {settingsOpen && (
        <SettingsPanel settings={settings} server={onServer} onSave={handleSave} onClose={() => setSettingsOpen(false)} />
      )}
    </div>
  );
}
