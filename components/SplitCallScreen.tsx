"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EMPTY_SETTINGS, loadSettings, saveSettings, settingsHeaders, type ClientSettings } from "@/lib/client-settings";
import { skipSpeech } from "@/lib/call/speech";
import { useCall } from "@/lib/call/useCall";
import { useLiveCall, useLiveVoice } from "@/lib/call/useLiveCall";
import { useTalkKeys } from "@/lib/call/useTalkKeys";
import { buildQuotation } from "@/lib/deal/quotation";
import { buyerOffers } from "@/lib/deal/offers";
import { canApprove } from "@/lib/deal/state";
import type { Floors, Party } from "@/lib/deal/types";
import { loadFloors, saveFloors } from "@/lib/floor-settings";
import { seesSellerSide, VIEWERS, type Viewer } from "@/lib/demo-login";
import { LABELS } from "@/lib/i18n/labels";
import { getLanguage, LANGUAGES, type LanguageCode } from "@/lib/languages";
import { PEOPLE } from "@/lib/people";
import { SAMPLE_LANGUAGES } from "@/lib/sample-deal/script";
import { loadGreetings, loadSample, SAMPLE_VOICE } from "@/lib/sample-deal/voice";
import { useSampleDeal } from "@/lib/sample-deal/useSampleDeal";
import { Captions } from "./Captions";
import { DealCard } from "./DealCard";
import { DebugPanel } from "./DebugPanel";
import { EndCallDialog } from "./EndCallDialog";
import { FloorNudge } from "./FloorNudge";
import { Avatar, Chip, SECONDARY } from "./Icons";
import { MicHelp } from "./MicHelp";
import { NumberCheckTile, OfferTile } from "./NumberTiles";
import { QuotationScreen, type Offer } from "./QuotationScreen";
import { ReadBackScreen } from "./ReadBackScreen";
import { SettingsPanel } from "./SettingsPanel";
import { SetuBridge } from "./SetuBridge";
import { SoFarCard } from "./SoFarCard";
import { StartScreen } from "./StartScreen";
import { StatusStrip } from "./StatusStrip";
import { TalkButton, type TalkState } from "./TalkButton";
import { Toast, type ToastAction } from "./Toast";
import { CallTimer, TopBar } from "./TopBar";
import { TranscriptDialog } from "./TranscriptDialog";

type Mode = "checking" | "live" | "no_key" | "offline";

export function SplitCallScreen() {
  const [mode, setMode] = useState<Mode>("checking");
  const [settings, setSettings] = useState<ClientSettings>(EMPTY_SETTINGS);
  const [floors, setFloors] = useState<Floors>({});
  /** Offers the seller has already answered, by voice or by tapping. */
  const [answeredOffers, setAnsweredOffers] = useState<string[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chosen, setChosen] = useState<Record<Party, LanguageCode>>({ seller: "hi-IN", buyer: "bn-IN" });
  const [sampleOn, setSampleOn] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [storageBlocked, setStorageBlocked] = useState(false);
  const [quotation, setQuotation] = useState<Offer | null>(null);
  const [viewer, setViewer] = useState<Viewer>("both");
  const [endingCall, setEndingCall] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [showTranscript, setShowTranscript] = useState(false);
  const [timingOpen, setTimingOpen] = useState(false);
  /** The person chose to look at the conversation instead of the final terms. */
  const [conversation, setConversation] = useState(false);
  const languages = sampleOn ? SAMPLE_LANGUAGES : chosen;
  const liveVoice = useLiveVoice(settings);
  const call = useCall(languages, sampleOn ? SAMPLE_VOICE : liveVoice.voice);
  const sample = useSampleDeal(call);
  const live = useLiveCall(call, liveVoice, settings, languages, floors);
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
    setFloors(loadFloors());
    void checkMode(saved);
  }, [checkMode]);

  // Runs after the start screen is up, so it never delays it.
  useEffect(loadGreetings, []);

  // New terms always come back to the final-terms screen.
  useEffect(() => {
    if (!call.readBack || deal.phase === "awaiting_confirmation") setConversation(false);
  }, [call.readBack, deal.phase]);

  function handleSave(next: ClientSettings, nextFloors: Floors | null) {
    if (live.inCall) live.end();
    setSettings(next);
    const stored = saveSettings(next);
    if (nextFloors) setFloors(nextFloors);
    setStorageBlocked(!(nextFloors ? saveFloors(nextFloors) && stored : stored));
    setSettingsOpen(false);
    setNotice(null);
    void checkMode(next);
  }

  function beginScreen() {
    setNotice(null);
    setQuotation(null);
    setConversation(false);
    setAnsweredOffers([]);
    setTimingOpen(false);
    setStartedAt(Date.now());
  }

  function startSample() {
    beginScreen();
    live.end();
    loadSample();
    setSampleOn(true);
    sample.start();
  }

  function startLive() {
    if (mode !== "live") {
      setNotice(
        mode === "no_key"
          ? "Live voice needs an API key. Add it in Settings, or try the sample deal."
          : "Not connected yet. Please wait a moment or reload.",
      );
      return;
    }
    beginScreen();
    void live.start();
  }

  /** Back to the start screen, from either kind of call. */
  function leave() {
    setQuotation(null);
    setEndingCall(false);
    setShowTranscript(false);
    if (sampleOn) {
      setSampleOn(false);
      sample.exit();
    } else {
      live.end();
    }
  }

  /** The call is over: the confirmed deal becomes a draft that only the seller sees. */
  function makeQuotation() {
    if (sampleOn) skipSpeech();
    else live.pause();
    setQuotation({ data: buildQuotation(deal, call.confirmedAt ?? Date.now()), sentAt: null, acceptedAt: null });
  }

  /** The buyer wants something else. The deal is still there, and any change must be confirmed again. */
  function askForChange() {
    setQuotation(null);
    setConversation(true);
    call.setHint({ party: "buyer", text: sampleOn ? "The sample ends here. In a live call, say what should change." : LABELS[languages.buyer].askChange });
  }

  function endCall() {
    if (canApprove(deal)) makeQuotation();
    else if (live.inCall && deal.lines.length > 0) setEndingCall(true);
    else leave();
  }

  function talkState(party: Party): TalkState {
    const { status } = call;
    if (status.kind === "listening") return status.party === party ? "recording" : "disabled";
    if (status.kind === "understanding") return status.party === party ? "understanding" : "disabled";
    if (status.kind === "speaking") return status.to === party ? "speaking" : "disabled";
    if (sampleOn) return sample.nextSide === party ? "idle" : "disabled";
    if (live.busy || live.recording) return "disabled";
    // Setu is waiting for the other side to say it again.
    return call.repeat && call.repeat.party !== party ? "disabled" : "idle";
  }

  function chooseLanguage(party: Party, language: LanguageCode) {
    setChosen((current) => ({ ...current, [party]: language }));
    if (live.inCall) call.setHint({ party, text: `Setu now listens and speaks in ${getLanguage(language).name} here` });
  }

  const inCall = sampleOn || live.inCall;
  const showReadBack = inCall && call.readBack && deal.phase !== "negotiating" && deal.pending.length === 0 && !conversation;

  const allOffers = buyerOffers(deal);
  const offers = allOffers.filter(({ key }) => !answeredOffers.includes(key));
  const lastSpeaker = call.transcript.findLast((entry) => entry.who !== "setu")?.who;
  // Whatever the seller says next, the offer has been answered.
  useEffect(() => {
    if (lastSpeaker === "seller") setAnsweredOffers(buyerOffers(call.getDeal()).map(({ key }) => key));
  }, [lastSpeaker, call.getDeal]);

  useTalkKeys({
    enabled: inCall && !settingsOpen && !endingCall && quotation === null,
    down: (party) => {
      if (talkState(party) !== "idle") return;
      if (sampleOn) void sample.press(party);
      else if (!(showReadBack && canApprove(deal))) void live.beginRecording(party);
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

  function startMessage(): string | null {
    if (mode === "checking" || mode === "live") return null;
    if (mode === "offline") return "Could not reach the app server. Reload the page, or try the sample deal.";
    if (present.sarvam) return "Almost ready: the LLM key, provider or model is missing. Add it in Settings, or try the sample deal.";
    if (present.llm) return "Almost ready: the Sarvam key is missing. Add it in Settings, or try the sample deal.";
    return "No API key set: add keys in Settings or .env, or try the sample deal.";
  }

  function guide(): string {
    const { status, repeat } = call;
    if (live.check) return `${PEOPLE[live.check.party].name}: check the numbers, then confirm · nothing was sent`;
    if (repeat) return `Waiting for ${PEOPLE[repeat.party].name} to repeat · nothing was sent`;
    if (canApprove(deal)) return "Deal confirmed. Rakesh can make the quotation and send it.";
    if (sampleOn) {
      const next = sample.nextSide;
      if (status.kind === "agreeing") return `Waiting for both to agree. Press ${next ? `${PEOPLE[next].name}'s` : "the"} talk button, or Start.`;
      return next ? `Press ${PEOPLE[next].name}'s talk button to continue` : "Ready";
    }
    if (status.kind === "agreeing") {
      const waiting = (["seller", "buyer"] as const).filter((party) => !live.agreed[party]).map((party) => PEOPLE[party].name);
      return `Waiting for a yes from ${waiting.join(" and ")}. Hold to say it, or Start.`;
    }
    if (deal.phase === "awaiting_confirmation") return "Both sides: say yes or no to the final terms";
    return "Hold a talk button and speak";
  }

  function stripActions() {
    const skip = { label: "Skip this line", onClick: skipSpeech };
    if (sampleOn) {
      return [
        ...(sample.agreeing ? [{ label: "Start", onClick: sample.agree, primary: true }] : []),
        ...(sample.busy ? [skip] : []),
      ];
    }
    const free = !live.busy && !live.recording;
    return [
      ...(!live.allAgreed && !live.recording ? [{ label: "Start", onClick: live.agree, primary: true }] : []),
      ...(call.status.kind === "speaking" ? [skip] : []),
      ...(free && call.repeat ? [{ label: "Continue without repeat", onClick: call.clearRepeat }] : []),
      ...(free && live.allAgreed && deal.phase === "negotiating" && deal.lines.length > 0
        ? [{ label: "Close deal", onClick: () => void live.closeDeal() }]
        : []),
    ];
  }

  const talk = (party: Party) => (
    <TalkButton
      party={party}
      language={languages[party]}
      state={talkState(party)}
      again={call.repeat?.party === party}
      onPress={() => void sample.press(party)}
      hold={live.inCall ? { start: () => void live.beginRecording(party), stop: () => live.endRecording(party) } : undefined}
      micStream={live.micStream}
    />
  );

  /** Numbers to confirm, above that side's talk button. */
  function tiles(party: Party) {
    return (
      <>
        {live.check?.party === party && <NumberCheckTile extraction={live.check.extraction} language={languages[party]} onAnswer={live.check.answer} />}
        {party === "seller" && seesSellerSide(viewer) && offers.map((offer) => (
          <OfferTile
            key={offer.key}
            offer={offer}
            language={languages.seller}
            busy={live.busy || live.recording !== null || deal.pending.length > 0}
            onAccept={sampleOn ? undefined : () => void live.acceptOffer(offer.line)}
            onReply={sampleOn ? undefined : () => setAnsweredOffers((keys) => [...keys, offer.key])}
          />
        ))}
      </>
    );
  }

  function person(party: Party) {
    const { name, city, role, initial } = PEOPLE[party];
    return (
      <div className="flex items-center justify-between gap-3 border-b border-line-soft pb-3">
        <div className="flex items-center gap-3">
          <Avatar party={party} initial={initial} />
          <div className="leading-tight">
            <h2 className="font-display text-lg font-semibold">{name} · {city}</h2>
            <p className="text-[13px] text-muted">{role}</p>
          </div>
        </div>
        {sampleOn ? (
          <span lang={languages[party]} title="The sample deal is in Hindi and Bengali" className="rounded-full border border-line bg-neutral px-3 py-1.5 text-sm">
            {getLanguage(languages[party]).native}
          </span>
        ) : (
          <select
            aria-label={`${role} language`}
            value={languages[party]}
            disabled={live.busy || live.recording !== null}
            onChange={(event) => {
              chooseLanguage(party, event.target.value as LanguageCode);
              event.target.blur(); // Space and Enter go back to talking.
            }}
            className="min-h-11 rounded-full border border-line bg-neutral px-3 text-sm disabled:text-muted"
          >
            {LANGUAGES.map(({ code, native }) => <option key={code} value={code}>{native}</option>)}
          </select>
        )}
      </div>
    );
  }

  const hint = (party: Party) =>
    call.hint?.party === party && !call.repeat ? <p role="status" className="text-center"><Chip tone="neutral">{call.hint.text}</Chip></p> : null;

  const modeChip = sampleOn ? (
    <Chip tone="neutral">Sample deal</Chip>
  ) : live.limitReached ? (
    <Chip tone="neutral">Live · turn limit reached</Chip>
  ) : (
    <Chip tone="good"><span aria-hidden="true" className="size-2 rounded-full bg-good-edge" />Live</Chip>
  );

  const sampleLabel = sampleOn && <span className="max-md:hidden"> · Sample deal — scripted conversation, no API key needed.</span>;

  const login = (
    <select
      aria-label="Demo login"
      value={viewer}
      onChange={(event) => {
        setViewer(event.target.value as Viewer);
        event.target.blur(); // Space and Enter go back to talking.
      }}
      className="min-h-11 rounded-[10px] border border-line bg-surface px-3 text-sm"
    >
      {VIEWERS.map((entry) => <option key={entry.viewer} value={entry.viewer}>Demo login: {entry.label}</option>)}
    </select>
  );

  let screen;
  if (quotation) {
    screen = (
      <>
        <TopBar>{modeChip}{login}</TopBar>
        <QuotationScreen
          offer={quotation}
          languages={languages}
          viewer={viewer}
          onSend={() => setQuotation({ ...quotation, sentAt: Date.now() })}
          onAccept={() => setQuotation({ ...quotation, acceptedAt: Date.now() })}
          onChange={askForChange}
          onTranscript={() => setShowTranscript(true)}
          onNewDeal={leave}
        />
      </>
    );
  } else if (!inCall) {
    screen = (
      <>
        <TopBar>
          {mode === "live" ? (
            <Chip tone="good"><span aria-hidden="true" className="size-2 rounded-full bg-good-edge" />Live · keys set</Chip>
          ) : mode === "offline" ? (
            <Chip tone="bad">Server not reachable</Chip>
          ) : mode === "no_key" ? (
            <Chip tone="neutral">No API key set</Chip>
          ) : (
            <Chip tone="neutral">Checking keys…</Chip>
          )}
          <button type="button" onClick={() => setSettingsOpen(true)} className={SECONDARY}>Settings</button>
        </TopBar>
        <StartScreen
          languages={chosen}
          onLanguage={chooseLanguage}
          message={storageBlocked ? "This browser blocked storage, so your settings last only until you reload." : startMessage()}
          notice={notice}
          sampleFirst={mode !== "live"}
          viewer={viewer}
          onViewer={setViewer}
          onStartLive={startLive}
          onStartSample={startSample}
        />
      </>
    );
  } else {
    const strip = (
      <>
        {live.inCall && timingOpen && <DebugPanel timings={live.timings} />}
        <StatusStrip
          status={call.status}
          languages={languages}
          guide={guide()}
          silentLanguages={call.silentLanguages}
          actions={stripActions()}
          timing={
            live.inCall
              ? {
                  open: timingOpen,
                  lastMs: live.timings.findLast((timing) => timing.firstAudioMs !== null)?.firstAudioMs ?? null,
                  onToggle: () => setTimingOpen(!timingOpen),
                }
              : null
          }
        />
      </>
    );
    const bar = (
      <TopBar middle={<><CallTimer key={startedAt} startedAt={startedAt} />{sampleLabel}</>}>
        {modeChip}
        {login}
        {sampleOn && <button type="button" onClick={startSample} className={SECONDARY}>Restart</button>}
        <button type="button" onClick={sampleOn ? leave : endCall} className={SECONDARY}>{sampleOn ? "Exit sample" : "End call"}</button>
      </TopBar>
    );
    screen = showReadBack ? (
      <>
        {bar}
        <ReadBackScreen
          deal={deal}
          languages={languages}
          viewer={viewer}
          captions={call.captions}
          transcript={call.transcript}
          confirmedAt={call.confirmedAt}
          talk={(party) => <div className="space-y-3">{tiles(party)}{talk(party)}{hint(party)}</div>}
          onApprove={makeQuotation}
          onTranscript={() => setShowTranscript(true)}
          onBack={() => setConversation(true)}
        />
        {strip}
      </>
    ) : (
      <>
        {bar}
        <main className={`grid flex-1 grid-cols-1 bg-surface lg:min-h-0 ${seesSellerSide(viewer) ? "lg:grid-cols-[minmax(0,1.5fr)_minmax(17rem,1fr)_6rem_minmax(0,1.35fr)]" : "lg:grid-cols-[minmax(0,1fr)_6rem_minmax(0,1fr)]"}`}>
          <section aria-label="Seller" className="flex min-w-0 flex-col gap-3 p-4 lg:min-h-0 lg:px-5">
            {person("seller")}
            <Captions party="seller" language={languages.seller} captions={call.captions.seller} repeat={call.repeat} large={call.textOnly === "seller"} />
            {seesSellerSide(viewer) && <FloorNudge deal={deal} language={languages.seller} except={offers.map(({ line }) => line.id)} />}
            {tiles("seller")}
            {hint("seller")}
            {talk("seller")}
          </section>
          {seesSellerSide(viewer) && <DealCard deal={deal} language={languages.seller} />}
          <SetuBridge status={call.status} repeat={call.repeat} languages={languages} waitingFor={deal.pending[0]?.party ?? null} />
          <section aria-label="Buyer" className="flex min-w-0 flex-col gap-3 p-4 lg:min-h-0 lg:px-5">
            {person("buyer")}
            <Captions party="buyer" language={languages.buyer} captions={call.captions.buyer} repeat={call.repeat} large={call.textOnly === "buyer"} />
            <SoFarCard deal={deal} language={languages.buyer} />
            {tiles("buyer")}
            {hint("buyer")}
            {talk("buyer")}
          </section>
        </main>
        {call.readBack && deal.phase !== "negotiating" && deal.pending.length === 0 && (
          <div className="border-t border-line bg-surface-2 px-4 py-2 text-center">
            <button type="button" onClick={() => setConversation(false)} className="min-h-11 font-semibold text-seller underline">See final terms</button>
          </div>
        )}
        {strip}
      </>
    );
  }

  return (
    <div className={`flex min-h-dvh flex-col ${inCall && !showReadBack && !quotation ? "lg:h-dvh lg:min-h-[44rem]" : ""}`}>
      {screen}
      {live.problem && (
        <Toast
          text={live.problem.text}
          tone={live.problem.kind === "limit" ? "neutral" : "error"}
          actions={problemActions()}
          onClose={live.dismissProblem}
        />
      )}
      {live.micProblem && (
        <MicHelp
          problem={live.micProblem}
          onRetry={() => {
            live.closeMicHelp();
            if (!live.inCall) startLive();
          }}
          onSample={startSample}
          onClose={live.closeMicHelp}
        />
      )}
      {endingCall && <EndCallDialog deal={deal} language={languages.seller} onBack={() => setEndingCall(false)} onEnd={leave} />}
      {showTranscript && <TranscriptDialog entries={call.transcript} languages={languages} onClose={() => setShowTranscript(false)} />}
      {settingsOpen && (
        <SettingsPanel settings={settings} server={onServer} floors={seesSellerSide(viewer) ? floors : null} onSave={handleSave} onClose={() => setSettingsOpen(false)} />
      )}
    </div>
  );
}
