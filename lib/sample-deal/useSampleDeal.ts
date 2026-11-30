"use client";

import { useEffect, useRef, useState } from "react";
import { pause, skipSpeech } from "@/lib/call/speech";
import type { Call } from "@/lib/call/useCall";
import { didntCatch, processTurn } from "@/lib/deal/engine";
import type { Party } from "@/lib/deal/types";
import { SAMPLE_SCRIPT } from "./script";

const FIRST_TURN = SAMPLE_SCRIPT.findIndex((step) => step.kind !== "consent");

/** Plays the scripted call one press at a time through the real call flow and deal engine. */
export function useSampleDeal(call: Call) {
  /** 0 = not running. Each start gets a new number, so Restart replays the greeting. */
  const [run, setRun] = useState(0);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const latestCall = useRef(call);
  useEffect(() => {
    latestCall.current = call;
  });

  const active = run > 0;
  const step = active ? SAMPLE_SCRIPT[index] : undefined;

  function setBusyNow(value: boolean) {
    busyRef.current = value;
    setBusy(value);
  }

  // Runs after the sample languages are in place, so the greeting uses them.
  useEffect(() => {
    if (run === 0) return;
    const current = latestCall.current;
    current.reset();
    const signal = current.getSignal();
    setIndex(0);
    setBusyNow(true);
    void current.greet(signal).then(() => {
      if (!signal.aborted) setBusyNow(false);
    });
    return () => current.stop();
  }, [run]);

  function start() {
    setRun((previous) => previous + 1);
  }

  function exit() {
    call.reset();
    setRun(0);
    setIndex(0);
    setBusyNow(false);
  }

  /** The "Start" tap: skips the greeting and both spoken yeses. */
  function agree() {
    call.stop();
    setBusyNow(false);
    setIndex(FIRST_TURN);
    call.setStatus({ kind: "ready" });
  }

  async function press(party: Party) {
    if (!step || step.side !== party || busyRef.current) return;
    setBusyNow(true);
    const signal = call.getSignal();
    call.setHint(null);
    call.setStatus({ kind: "listening", party });

    if (step.kind === "unclear") {
      await pause(1200, signal);
    } else {
      call.caption(party, "own", step.spokenText, step.lang);
      await call.play(step.spokenText, step.lang, signal);
    }
    if (signal.aborted) return;

    if (step.kind === "consent") {
      call.record({ who: party, [party]: step.spokenText });
      call.setStatus({ kind: index + 1 < FIRST_TURN ? "agreeing" : "ready" });
    } else {
      call.setStatus({ kind: "understanding", party });
      await pause(600, signal);
      if (signal.aborted) return;
      const result =
        step.kind === "unclear"
          ? didntCatch(call.getDeal(), party)
          : processTurn(call.getDeal(), { id: step.id, party, at: Date.now(), extraction: step.extraction });
      await call.present(result, party, step.spokenText, signal, step.kind === "unclear" ? { reason: "0.4 s, too quiet" } : { extraction: step.extraction });
      if (signal.aborted) return;
    }
    setIndex(index + 1);
    setBusyNow(false);
  }

  return {
    active,
    busy,
    start,
    exit,
    agree,
    press,
    skip: skipSpeech,
    nextSide: busy || !step ? null : step.side,
    agreeing: step?.kind === "consent",
    finished: active && !step,
  };
}
