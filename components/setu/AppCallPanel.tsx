"use client";

import type { AppCallView } from "@/lib/finale/app-call";
import { END_TEXT } from "@/lib/finale/client";
import { Chip, MicIcon, PRIMARY, SECONDARY } from "../Icons";
import { CARD, ErrorLine } from "./SetuShell";

/** What the seller should do now, from the call's phase. */
function prompt(view: AppCallView, buyer: string): string {
  if (view.status === "starting") return "Starting the microphone…";
  if (view.status === "joining") return "Joining the call…";
  if (view.status === "ended") return view.endReason ? `Call ended · ${END_TEXT[view.endReason] ?? view.endReason}` : "Call ended";
  if (view.status === "failed") return "The call could not start";
  if (view.playing) return "Setu is speaking";
  switch (view.phase) {
    case "dialing_buyer":
      return `Calling ${buyer}…`;
    case "buyer_language":
    case "buyer_consent":
      return `${buyer} is answering Setu's questions (language, consent)`;
    case "buyer_opening":
      return `${buyer} has joined`;
    case "listening":
      return view.open ? "Your turn · speak, then pause" : `${buyer}'s turn`;
    case "interpreting":
      return "Setu is passing it on…";
    case "speaking":
      return `${buyer} is hearing it`;
    case "ending":
      return "Ending the call…";
    default:
      return "Connected";
  }
}

interface Props {
  view: AppCallView;
  buyer: string;
  onMute: (muted: boolean) => void;
  onKey: (digit: "1" | "2") => void;
  onHangup: () => void;
}

/** The seller's controls on an app-to-phone call. The transcript is shown below it. */
export function AppCallPanel({ view, buyer, onMute, onKey, onHangup }: Props) {
  const live = view.status === "live";
  return (
    <section className={`${CARD} border-seller-ring`} aria-live="polite">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-xl font-bold">Call from the app</h2>
        <Chip tone={view.status === "failed" ? "bad" : view.status === "ended" ? "neutral" : "heard"}>{live ? "Live" : view.status === "ended" ? "Ended" : view.status === "failed" ? "Failed" : "Connecting"}</Chip>
      </div>
      <p className="mt-3 text-2xl font-semibold">{prompt(view, buyer)}</p>
      <ErrorLine text={view.error} />
      {live && (
        <>
          <div className="mt-4 flex items-center gap-3" aria-label="Microphone level">
            <MicIcon className={`size-5 ${view.muted ? "text-faint" : "text-seller"}`} />
            <div className="h-2.5 w-48 overflow-hidden rounded-full bg-line-soft">
              <div className="h-full bg-seller transition-[width] duration-100" style={{ width: `${Math.round(view.level * 100)}%` }} />
            </div>
            {view.muted && <span className="text-sm text-muted">Muted</span>}
          </div>
          <p className="mt-2 text-sm text-muted">Headphones help: Setu&apos;s voice from speakers can reach the microphone. When Setu asks you a yes/no question, you can also tap:</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={PRIMARY} onClick={() => onKey("1")}>Yes (1)</button>
            <button type="button" className={SECONDARY} onClick={() => onKey("2")}>No (2)</button>
            <button type="button" className={SECONDARY} onClick={() => onMute(!view.muted)}>{view.muted ? "Unmute" : "Mute"}</button>
            <button type="button" className={`${SECONDARY} ml-auto border-bad-edge text-bad-ink`} onClick={onHangup}>End call</button>
          </div>
        </>
      )}
    </section>
  );
}
