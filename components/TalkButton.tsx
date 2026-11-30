"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { TALK_KEYS } from "@/lib/call/useTalkKeys";
import { otherParty, type Party } from "@/lib/deal/types";
import { LABELS } from "@/lib/i18n/labels";
import { fill } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";
import { MicIcon, Waveform } from "./Icons";

export type TalkState = "idle" | "recording" | "understanding" | "speaking" | "disabled";

interface Props {
  party: Party;
  language: LanguageCode;
  state: TalkState;
  /** This side was asked to repeat. */
  again: boolean;
  /** Sample deal: one press. */
  onPress: () => void;
  /** Live: hold to record. A quick tap (or a key) starts, and another stops. */
  hold?: { start: () => void; stop: () => void };
  micStream?: () => MediaStream | null;
}

/** Shorter than this is a tap, not a hold. */
const TAP_MS = 300;
const BARS = 7;

/** Bars that follow the microphone. Without one (the sample deal) they simply move. */
function MicLevel({ stream }: { stream: MediaStream | null }) {
  const [level, setLevel] = useState<number | null>(null);
  useEffect(() => {
    if (!stream || typeof AudioContext === "undefined") return;
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    const source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      const loudest = samples.reduce((max, value) => Math.max(max, Math.abs(value - 128)), 0);
      setLevel(Math.min(1, loudest / 64));
    }, 80);
    return () => {
      clearInterval(timer);
      source.disconnect();
      void context.close();
    };
  }, [stream]);

  if (level === null) return <Waveform active className="bg-white" />;
  return (
    <span aria-hidden="true" className="inline-flex h-7 items-center gap-1">
      {Array.from({ length: BARS }, (_, index) => {
        const shape = 1 - Math.abs(index - (BARS - 1) / 2) / BARS;
        return <span key={index} className="w-1 rounded-full bg-white" style={{ height: `${Math.max(4, 28 * level * shape)}px` }} />;
      })}
    </span>
  );
}

export function TalkButton({ party, language, state, again, onPress, hold, micStream }: Props) {
  const labels = LABELS[language];
  const pressedAt = useRef<number | null>(null);
  const usable = state === "idle";
  const recording = state === "recording";
  const identity =
    party === "seller" ? "bg-seller text-white hover:bg-seller-hover active:bg-seller-hover" : "bg-buyer text-white hover:brightness-90 active:brightness-90";
  const look = {
    idle: identity,
    recording: identity,
    understanding: `${identity} animate-understanding cursor-default`,
    speaking: `${identity} cursor-default`,
    disabled: "cursor-not-allowed border border-line bg-neutral text-muted",
  }[state];

  function toggle() {
    if (recording) hold!.stop();
    else if (usable) hold!.start();
  }

  function handleDown(event: PointerEvent<HTMLButtonElement>) {
    if (!hold || event.button !== 0) return;
    if (recording) {
      hold.stop(); // The second tap.
      return;
    }
    if (!usable) return;
    // Keeps the release even if the finger slides off the button.
    event.currentTarget.setPointerCapture(event.pointerId);
    pressedAt.current = event.timeStamp;
    hold.start();
  }

  function handleUp(event: PointerEvent<HTMLButtonElement>) {
    if (!hold || pressedAt.current === null) return;
    // So Space and Enter go back to meaning seller and buyer after a mouse press.
    event.currentTarget.blur();
    const tapped = event.type === "pointerup" && event.timeStamp - pressedAt.current < TAP_MS;
    pressedAt.current = null;
    if (!tapped) hold.stop();
  }

  return (
    <button
      type="button"
      data-talk={party}
      data-state={state}
      // Stays focusable while waiting, so keyboard users keep their place.
      aria-disabled={!usable && !(recording && hold)}
      aria-pressed={hold ? recording : undefined}
      // A mouse or finger press never takes the keyboard.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={handleDown}
      onPointerUp={handleUp}
      onPointerCancel={handleUp}
      onContextMenu={(event) => hold && event.preventDefault()}
      onClick={(event) => {
        if (!hold) {
          if (event.detail > 0) event.currentTarget.blur();
          if (usable) onPress();
        } else if (event.detail === 0) {
          toggle(); // Space or Enter.
        }
      }}
      className={`flex min-h-[84px] w-full items-center justify-center gap-3 rounded-2xl px-5 py-3 text-xl font-semibold select-none ${hold ? "touch-none" : ""} ${look}`}
    >
      {state === "idle" && <MicIcon className="size-6" />}
      {recording && !hold && <Waveform active className="bg-white" />}
      {recording && hold && (
        <>
          <span aria-hidden="true" className="size-3.5 shrink-0 rounded-full border-2 border-white bg-bad-edge" />
          <MicLevel stream={micStream?.() ?? null} />
        </>
      )}
      {state === "speaking" && <Waveform active className="bg-white" />}
      <span lang={language}>
        {state === "idle" && (!hold ? labels.play : again ? labels.sayAgain : labels.hold)}
        {recording && (hold ? labels.listening : labels.names[party])}
        {state === "understanding" && labels.understanding}
        {state === "speaking" && labels.setuSpeaking}
        {state === "disabled" && fill(labels.turnOf, { name: labels.names[otherParty(party)] })}
      </span>
      {(state === "idle" || state === "disabled") && (
        <span className="text-base font-normal" lang="en">· {TALK_KEYS[party].label}</span>
      )}
    </button>
  );
}
