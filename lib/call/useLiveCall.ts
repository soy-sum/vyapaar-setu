"use client";

import { useEffect, useRef, useState } from "react";
import type { ClientSettings } from "@/lib/client-settings";
import { dealContext } from "@/lib/deal/context";
import { didntCatch, processTurn, requestClose } from "@/lib/deal/engine";
import { parseExtraction } from "@/lib/deal/extraction";
import { otherParty, type Action, type EngineResult, type Party } from "@/lib/deal/types";
import { SETU_LINES } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";
import { ApiError, callApi, newId } from "./api";
import type { TurnTiming } from "./latency";
import { LiveVoice } from "./live-voice";
import { MicError, MIN_RECORDING_MS, Recorder, type MicProblem, type Recording } from "./recorder";
import type { Call } from "./useCall";

const MIC_MESSAGES: Record<MicProblem, string> = {
  denied: "Microphone blocked. Allow it in the browser's address bar, or try the sample deal.",
  missing: "No working microphone found. Plug one in, or try the sample deal.",
  unsupported: "This browser cannot record here. Open the app on localhost or HTTPS, or try the sample deal.",
};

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
export function useLiveCall(call: Call, live: Live, settings: ClientSettings, languages: Record<Party, LanguageCode>) {
  const [started, setStarted] = useState(false);
  const [agreed, setAgreed] = useState<Record<Party, boolean>>({ seller: false, buyer: false });
  const [recording, setRecording] = useState<Party | null>(null);
  const [busy, setBusy] = useState(false);
  const [timings, setTimings] = useState<TurnTiming[]>([]);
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

  function showError(party: Party, error: unknown) {
    const api = error instanceof ApiError ? error : new ApiError("UNKNOWN", "Something went wrong. Please try again.");
    const text =
      api.code === "TURN_LIMIT_REACHED"
        ? SETU_LINES[languages[party]].turnLimit
        : api.code === "KEY_NOT_SET"
          ? "Live voice needs an API key. Add it in Settings, or try the sample deal."
          : api.message;
    call.setHint({ party, text });
  }

  function addTiming(timing: TurnTiming) {
    setTimings((list) => [...list, timing].slice(-MAX_TIMINGS));
  }

  function updateTiming(id: string, change: Partial<TurnTiming>) {
    setTimings((list) => list.map((timing) => (timing.id === id ? { ...timing, ...change } : timing)));
  }

  /** Points the voice at a new turn, and records when its first sound is heard. */
  function beginTurn(turnId: string, signal: AbortSignal, party: Party, endedAt: number | null) {
    live.turnId.current = turnId;
    live.signal.current = signal;
    live.voice.clear();
    let first = true;
    live.onStart.current = ({ ttsMs }) => {
      if (!first) return;
      first = false;
      updateTiming(turnId, { ttsMs, firstAudioMs: endedAt === null ? null : performance.now() - endedAt });
    };
    live.onFallback.current = () => call.setHint({ party, text: "Voice unavailable, showing text" });
  }

  /** Must be called from a press, so the browser allows sound and the microphone. */
  async function start() {
    if (busyRef.current || started) return;
    live.voice.unlock();
    call.reset();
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
      call.setHint({ party: "seller", text: MIC_MESSAGES[error instanceof MicError ? error.problem : "denied"] });
      return;
    }
    if (signal.aborted) return;
    beginTurn("greeting", signal, "seller", null);
    await call.greet(signal);
    if (!signal.aborted) setBusyNow(false);
  }

  function end() {
    wanted.current = null;
    current.current = null;
    call.reset();
    live.voice.clear();
    recorder.current?.close();
    setStarted(false);
    setRecording(null);
    setBusyNow(false);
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
    const mic = (recorder.current ??= new Recorder());
    wanted.current = party;
    if (!mic.ready) {
      try {
        await mic.open();
      } catch (error) {
        wanted.current = null;
        call.setHint({ party, text: MIC_MESSAGES[error instanceof MicError ? error.problem : "denied"] });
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
      call.setHint({ party, text: MIC_MESSAGES.missing });
      idle();
    }
  }

  function endRecording(party: Party) {
    if (wanted.current === party) wanted.current = null;
    if (current.current?.party === party) current.current.finish();
  }

  async function present(result: EngineResult, party: Party, original: string, signal: AbortSignal) {
    for (const side of ["seller", "buyer"] as const) {
      const asked = result.actions.findLast((action) => action.to === side && !("silent" in action) && /^ask_|^read_back|^didnt_catch/.test(action.type));
      // A repeat request leaves the earlier question open.
      if (asked && asked.type !== "didnt_catch") lastQuestion.current[side] = asked;
      else if (side === party && !asked) lastQuestion.current[side] = null;
    }
    await call.present(result, party, original, signal);
  }

  async function handleTurn(party: Party, { audio, durationMs, endedAt }: Recording) {
    const signal = call.getSignal();
    const id = newId();
    const listener = otherParty(party);
    setBusyNow(true);
    beginTurn(id, signal, party, endedAt);
    addTiming({ id, party, at: Date.now(), sttMs: null, llmMs: null, ttsMs: null, firstAudioMs: null, note: "" });
    const options = { settings, turnId: id, signal };

    try {
      if (durationMs < MIN_RECORDING_MS || audio.size === 0) {
        updateTiming(id, { note: "too short" });
        await present(didntCatch(call.getDeal(), party), party, "", signal);
        if (!signal.aborted) call.setHint({ party, text: "Hold the button while you speak" });
        return;
      }

      call.setStatus({ kind: "understanding", party });
      const form = new FormData();
      form.set("audio", audio);
      form.set("language", languages[party]);
      let clock = performance.now();
      const { text } = await callApi<{ text: string }>("/api/stt", form, options);
      updateTiming(id, { sttMs: performance.now() - clock });
      if (signal.aborted) return;
      if (!text) {
        updateTiming(id, { note: "nothing heard" });
        await present(didntCatch(call.getDeal(), party), party, "", signal);
        return;
      }
      call.caption(party, "own", text, languages[party]);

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

      const result = processTurn(call.getDeal(), { id, party, at: Date.now(), extraction });
      await present(result, party, text, signal);
    } catch (error) {
      if (signal.aborted) return;
      updateTiming(id, { note: error instanceof ApiError ? error.code : "error" });
      showError(party, error);
    } finally {
      if (!signal.aborted) {
        setBusyNow(false);
        idle();
      }
    }
  }

  async function closeDeal() {
    if (busyRef.current || recording) return;
    const signal = call.getSignal();
    setBusyNow(true);
    beginTurn(newId(), signal, "seller", null);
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
    agree,
    closeDeal,
    beginRecording,
    endRecording,
  };
}
