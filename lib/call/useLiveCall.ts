"use client";

import { useEffect, useRef, useState } from "react";
import type { ClientSettings } from "@/lib/client-settings";
import { dealContext } from "@/lib/deal/context";
import { didntCatch, processTurn, requestClose } from "@/lib/deal/engine";
import { parseExtraction } from "@/lib/deal/extraction";
import { hasNumbers } from "@/lib/deal/offers";
import { renderOfferAccepted } from "@/lib/deal/lines";
import { otherParty, type Action, type EngineResult, type Extraction, type Floors, type LineItem, type Party } from "@/lib/deal/types";
import { LABELS } from "@/lib/i18n/labels";
import { SETU_LINES } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";
import { callApi, newId } from "./api";
import { describeFailure } from "./failures";
import type { TurnTiming } from "./latency";
import { LiveVoice } from "./live-voice";
import { isSilent } from "./loudness";
import { MicError, MIN_RECORDING_MS, Recorder, type MicProblem, type Recording } from "./recorder";
import { speak as browserSpeak } from "./speech";
import type { Call, TurnDetails } from "./useCall";

/** A turn that could not be finished. Kept so the same recording can be sent again. */
interface FailedTurn {
  id: string;
  party: Party;
  recording: Recording;
  /** Set when speech-to-text had already worked. */
  text: string | null;
}

export interface LiveProblem {
  text: string;
  kind: "retry" | "key" | "limit" | "other";
}

const MAX_TIMINGS = 50;

/** The live voice object is made before useCall, which needs it in order to speak. */
export function useLiveVoice(settings: ClientSettings) {
  const latest = useRef(settings);
  const turnId = useRef("setup");
  const signal = useRef<AbortSignal>(new AbortController().signal);
  const onStart = useRef<(info: { ttsMs: number | null }) => void>(() => {});
  const onFallback = useRef<() => void>(() => {});
  useEffect(() => {
    latest.current = settings;
  });
  const [voice] = useState(
    () =>
      new LiveVoice({
        fetchClip: (text, language) =>
          callApi("/api/tts", { text, language }, { settings: latest.current, turnId: turnId.current, signal: signal.current }),
        onStart: (info) => onStart.current(info),
        onFallback: () => onFallback.current(),
      }),
  );
  return { voice, turnId, signal, onStart, onFallback };
}

type Live = ReturnType<typeof useLiveVoice>;

/** Push-to-talk call: record, transcribe, interpret, run the deal engine, speak (SPEC 5). */
export function useLiveCall(call: Call, live: Live, settings: ClientSettings, languages: Record<Party, LanguageCode>, floors: Floors) {
  const [started, setStarted] = useState(false);
  const [agreed, setAgreed] = useState<Record<Party, boolean>>({ seller: false, buyer: false });
  const [recording, setRecording] = useState<Party | null>(null);
  const [busy, setBusy] = useState(false);
  const [timings, setTimings] = useState<TurnTiming[]>([]);
  const [problem, setProblem] = useState<LiveProblem | null>(null);
  const [micProblem, setMicProblem] = useState<MicProblem | null>(null);
  const [limitReached, setLimitReached] = useState(false);
  /** Numbers waiting for their speaker to confirm. Nothing has reached the deal or the other side yet. */
  const [check, setCheck] = useState<{ party: Party; extraction: Extraction; answer: (right: boolean) => void } | null>(null);
  const failed = useRef<FailedTurn | null>(null);
  const busyRef = useRef(false);
  const agreedRef = useRef(agreed);
  const recorder = useRef<Recorder | null>(null);
  const current = useRef<{ party: Party; finish: () => void } | null>(null);
  /** Set while the mic is opening, so a release during the permission prompt is not lost. */
  const wanted = useRef<Party | null>(null);
  const lastQuestion = useRef<Record<Party, Action | null>>({ seller: null, buyer: null });

  useEffect(() => () => recorder.current?.close(), []);

  const inCall = started;
  const allAgreed = agreed.seller && agreed.buyer;

  function setBusyNow(value: boolean) {
    busyRef.current = value;
    setBusy(value);
  }

  function setAgreedNow(value: Record<Party, boolean>) {
    agreedRef.current = value;
    setAgreed(value);
  }

  function idle() {
    call.setStatus(agreedRef.current.seller && agreedRef.current.buyer ? { kind: "ready" } : { kind: "agreeing" });
  }

  /** Says what went wrong and what can be done. The deal itself is never touched. */
  async function fail(turn: FailedTurn, error: unknown, signal: AbortSignal) {
    const failure = describeFailure(error);
    updateTiming(turn.id, { note: failure.code });
    const { party } = turn;
    if (failure.kind === "limit") {
      const text = SETU_LINES[languages[party]].turnLimit;
      setLimitReached(true);
      setProblem({ kind: "limit", text });
      call.caption(party, "setu", text, languages[party]);
      call.setStatus({ kind: "speaking", to: party });
      // The voice service counts against the same limit, so use the browser's voice.
      await browserSpeak(text, languages[party], signal);
      return;
    }
    failed.current = failure.kind === "retry" ? turn : null;
    setProblem({ kind: failure.kind, text: failure.message });
  }

  function clearProblem() {
    setProblem(null);
    failed.current = null;
  }

  function addTiming(timing: TurnTiming) {
    setTimings((list) => [...list, timing].slice(-MAX_TIMINGS));
  }

  function updateTiming(id: string, change: Partial<TurnTiming>) {
    setTimings((list) => list.map((timing) => (timing.id === id ? { ...timing, ...change } : timing)));
  }

  /** Points the voice at a new turn, and records when its first sound is heard. */
  function beginTurn(turnId: string, signal: AbortSignal, endedAt: number | null) {
    live.turnId.current = turnId;
    live.signal.current = signal;
    live.voice.clear();
    let first = true;
    live.onStart.current = ({ ttsMs }) => {
      if (!first) return;
      first = false;
      updateTiming(turnId, { ttsMs, firstAudioMs: endedAt === null ? null : performance.now() - endedAt });
    };
    live.onFallback.current = call.markTextOnly;
  }

  /** Must be called from a press, so the browser allows sound and the microphone. */
  async function start() {
    if (busyRef.current || started) return;
    clearProblem();
    setMicProblem(null);
    setLimitReached(false);
    live.voice.unlock();
    call.reset(floors);
    setAgreedNow({ seller: false, buyer: false });
    lastQuestion.current = { seller: null, buyer: null };
    setTimings([]);
    setStarted(true);
    setBusyNow(true);
    const signal = call.getSignal();
    recorder.current ??= new Recorder();
    try {
      await recorder.current.open();
    } catch (error) {
      if (signal.aborted) return;
      setStarted(false);
      setBusyNow(false);
      call.setStatus({ kind: "ready" });
      setMicProblem(error instanceof MicError ? error.problem : "denied");
      return;
    }
    if (signal.aborted) return;
    beginTurn(newId(), signal, null);
    await call.greet(signal);
    if (!signal.aborted) setBusyNow(false);
  }

  function end() {
    wanted.current = null;
    current.current = null;
    clearProblem();
    setMicProblem(null);
    setLimitReached(false);
    call.reset();
    live.voice.clear();
    recorder.current?.close();
    setStarted(false);
    setRecording(null);
    setBusyNow(false);
  }

  /** The talking is over but the deal is kept. The microphone opens again if someone speaks. */
  function pause() {
    wanted.current = null;
    current.current = null;
    setRecording(null);
    call.stop();
    live.voice.clear();
    recorder.current?.close();
    setBusyNow(false);
    if (started) idle();
  }

  /** The "Start" tap, in place of both spoken yeses. */
  function agree() {
    call.stop();
    live.signal.current = call.getSignal();
    setAgreedNow({ seller: true, buyer: true });
    setBusyNow(false);
    call.setStatus({ kind: "ready" });
  }

  async function beginRecording(party: Party) {
    if (busyRef.current || current.current || wanted.current) return;
    live.voice.unlock();
    call.setHint(null);
    // Speaking again replaces a turn that failed.
    clearProblem();
    if (limitReached) {
      setProblem({ kind: "limit", text: SETU_LINES[languages[party]].turnLimit });
      return;
    }
    const mic = (recorder.current ??= new Recorder());
    wanted.current = party;
    if (!mic.ready) {
      try {
        await mic.open();
      } catch (error) {
        wanted.current = null;
        setMicProblem(error instanceof MicError ? error.problem : "denied");
        return;
      }
      if (wanted.current !== party) {
        call.setHint({ party, text: "Microphone ready. Hold the button while you speak." });
        return;
      }
    }
    wanted.current = null;
    try {
      const { done, finish } = mic.start();
      current.current = { party, finish };
      setRecording(party);
      call.setStatus({ kind: "listening", party });
      void done.then((result) => {
        if (current.current?.finish !== finish) return; // The call ended meanwhile.
        current.current = null;
        setRecording(null);
        void handleTurn(party, result);
      });
    } catch {
      mic.close();
      setMicProblem("missing");
      idle();
    }
  }

  function endRecording(party: Party) {
    if (wanted.current === party) wanted.current = null;
    if (current.current?.party === party) current.current.finish();
  }

  async function present(result: EngineResult, party: Party, original: string, signal: AbortSignal, details?: TurnDetails) {
    for (const side of ["seller", "buyer"] as const) {
      const asked = result.actions.findLast((action) => action.to === side && !("silent" in action) && /^ask_|^read_back|^didnt_catch/.test(action.type));
      // A repeat request leaves the earlier question open.
      if (asked && asked.type !== "didnt_catch") lastQuestion.current[side] = asked;
      else if (side === party && !asked) lastQuestion.current[side] = null;
    }
    await call.present(result, party, original, signal, details);
  }

  function retry() {
    const turn = failed.current;
    if (!turn || busyRef.current || current.current) return;
    live.voice.unlock();
    setProblem(null);
    failed.current = null;
    void handleTurn(turn.party, { ...turn.recording, endedAt: performance.now() }, turn);
  }

  async function handleTurn(party: Party, recording: Recording, earlier?: FailedTurn) {
    const { audio, durationMs, endedAt } = recording;
    const signal = call.getSignal();
    // A retry is still the same turn, so it does not use up another one.
    const turn: FailedTurn = earlier ?? { id: newId(), party, recording, text: null };
    const { id } = turn;
    const listener = otherParty(party);
    setBusyNow(true);
    beginTurn(id, signal, endedAt);
    if (!earlier) addTiming({ id, party, at: Date.now(), sttMs: null, llmMs: null, ttsMs: null, firstAudioMs: null, note: "" });
    const options = { settings, turnId: id, signal };

    try {
      call.setStatus({ kind: "understanding", party });
      if (durationMs < MIN_RECORDING_MS || audio.size === 0 || (turn.text === null && (await isSilent(audio)))) {
        if (signal.aborted) return;
        updateTiming(id, { note: "too short or silent" });
        const result = didntCatch(call.getDeal(), party);
        const length = `${(durationMs / 1000).toFixed(1)} s`;
        await present(result, party, "", signal, { reason: `${length}, ${durationMs < MIN_RECORDING_MS ? "too short" : "too quiet"}` });
        const repeated = result.state.failures[party] >= 2;
        if (!signal.aborted && !repeated) call.setHint({ party, text: "Hold the button while you speak" });
        return;
      }

      let clock = performance.now();
      if (turn.text === null) {
        const form = new FormData();
        form.set("audio", audio);
        form.set("language", languages[party]);
        const { text } = await callApi<{ text: string }>("/api/stt", form, options);
        updateTiming(id, { sttMs: performance.now() - clock });
        if (signal.aborted) return;
        if (!text) {
          updateTiming(id, { note: "nothing heard" });
          await present(didntCatch(call.getDeal(), party), party, "", signal, { reason: "no words heard" });
          return;
        }
        turn.text = text;
        call.caption(party, "own", text, languages[party]);
      }
      const { text } = turn;

      const agreeing = !(agreedRef.current.seller && agreedRef.current.buyer);
      const context = agreeing
        ? `The call has not started. Setu just asked this speaker: "${SETU_LINES["en-IN"].greeting}" A yes to that is confirm_yes; a no is confirm_no.`
        : dealContext(call.getDeal(), party, lastQuestion.current[party]);
      clock = performance.now();
      const raw = await callApi<unknown>(
        "/api/translate-extract",
        { text, from: languages[party], to: languages[listener], party, context },
        options,
      );
      updateTiming(id, { llmMs: performance.now() - clock });
      if (signal.aborted) return;
      const extraction = parseExtraction(raw);
      updateTiming(id, { note: extraction.intent });

      if (agreeing) {
        call.record({ who: party, [party]: text });
        if (extraction.intent === "confirm_yes" || extraction.intent === "accept") {
          setAgreedNow({ ...agreedRef.current, [party]: true });
        } else if (extraction.intent === "confirm_no" || extraction.intent === "reject") {
          setAgreedNow({ ...agreedRef.current, [party]: false });
          call.setHint({ party, text: "Not started. Say yes when you are ready, or end the call." });
        } else {
          call.setHint({ party, text: "Waiting for a yes from both sides, or tap Start" });
        }
        return;
      }

      if (hasNumbers(extraction)) {
        const askedAt = performance.now();
        const right = await askIfRight(party, extraction, signal);
        if (signal.aborted) return;
        if (!right) {
          updateTiming(id, { note: "taken back by the speaker" });
          call.setHint({ party, text: LABELS[languages[party]].sayAgain });
          return;
        }
        // Time spent reading the tile is not the app's latency.
        beginTurn(id, signal, endedAt + (performance.now() - askedAt));
      }

      const result = processTurn(call.getDeal(), { id, party, at: Date.now(), extraction });
      await present(result, party, text, signal, { extraction });
    } catch (error) {
      if (!signal.aborted) await fail(turn, error, signal);
    } finally {
      if (!signal.aborted) {
        setBusyNow(false);
        idle();
      }
    }
  }

  /** Shows the speaker what was understood. False means the turn is thrown away. */
  function askIfRight(party: Party, extraction: Extraction, signal: AbortSignal): Promise<boolean> {
    return new Promise((resolve) => {
      const answer = (right: boolean) => {
        signal.removeEventListener("abort", stop);
        setCheck(null);
        resolve(right);
      };
      const stop = () => answer(false);
      signal.addEventListener("abort", stop);
      setCheck({ party, extraction, answer });
      call.setStatus({ kind: "ready" });
    });
  }

  /** The seller tapped Accept on the buyer's price. Both still confirm the final terms. */
  async function acceptOffer(line: LineItem) {
    if (busyRef.current || current.current || wanted.current) return;
    live.voice.unlock();
    clearProblem();
    const signal = call.getSignal();
    const id = newId();
    setBusyNow(true);
    beginTurn(id, signal, null);
    const said = renderOfferAccepted(line, languages.seller);
    call.caption("seller", "own", said, languages.seller);
    const extraction = parseExtraction({ intent: "accept", llm_confidence: 1, translation: renderOfferAccepted(line, languages.buyer) });
    await present(processTurn(call.getDeal(), { id, party: "seller", at: Date.now(), extraction }), "seller", said, signal);
    if (!signal.aborted) {
      setBusyNow(false);
      idle();
    }
  }

  async function closeDeal() {
    if (busyRef.current || recording) return;
    const signal = call.getSignal();
    setBusyNow(true);
    beginTurn(newId(), signal, null);
    await present(requestClose(call.getDeal(), "seller"), "seller", "", signal);
    if (!signal.aborted) {
      setBusyNow(false);
      idle();
    }
  }

  return {
    inCall,
    allAgreed,
    agreed,
    busy,
    recording,
    timings,
    start,
    end,
    pause,
    agree,
    closeDeal,
    check,
    acceptOffer,
    problem,
    dismissProblem: () => setProblem(null),
    retry,
    micProblem,
    closeMicHelp: () => setMicProblem(null),
    limitReached,
    micStream: () => recorder.current?.mediaStream ?? null,
    beginRecording,
    endRecording,
  };
}
