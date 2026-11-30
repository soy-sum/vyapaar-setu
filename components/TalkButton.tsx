"use client";

import { useRef, type PointerEvent } from "react";
import { getLanguage, type LanguageCode } from "@/lib/languages";
import type { Party } from "@/lib/deal/types";

export type TalkState = "normal" | "next" | "waiting" | "listening";

interface Props {
  party: Party;
  language: LanguageCode;
  state: TalkState;
  /** Small English line under the native label. */
  note: string;
  /** Sample deal, or not in a call: one press. */
  onPress: () => void;
  /** Live: hold to record. A quick tap (or a key) starts, and another stops. */
  hold?: { start: () => void; stop: () => void };
}

/** Shorter than this is a tap, not a hold. */
const TAP_MS = 300;

export function TalkButton({ party, language, state, note, onPress, hold }: Props) {
  const { talk } = getLanguage(language);
  const pressedAt = useRef<number | null>(null);
  const usable = state === "normal" || state === "next";
  const listening = state === "listening";

  const color = party === "seller" ? "bg-seller" : "bg-buyer";
  const look = {
    normal: color,
    next: `${color} ring-4 ring-notice-edge ring-offset-2 motion-safe:animate-pulse`,
    waiting: "cursor-not-allowed bg-[#8f9aa8]",
    listening: "bg-alert-ink",
  }[state];

  function toggle() {
    if (listening) hold!.stop();
    else if (usable) hold!.start();
  }

  function handleDown(event: PointerEvent<HTMLButtonElement>) {
    if (!hold || event.button !== 0) return;
    if (listening) {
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
      // Stays focusable while waiting, so keyboard users keep their place.
      aria-disabled={state === "waiting" || (listening && !hold)}
      aria-pressed={hold ? listening : undefined}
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
      className={`flex min-h-16 w-full items-center justify-center gap-3 rounded-xl px-5 py-3 text-lg font-semibold text-white select-none active:translate-y-px ${hold ? "touch-none" : ""} ${look}`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </svg>
      <span className="text-left leading-tight">
        <span lang={language} className="block">{talk}</span>
        <span className="block text-sm font-normal" lang="en">{note}</span>
      </span>
    </button>
  );
}
