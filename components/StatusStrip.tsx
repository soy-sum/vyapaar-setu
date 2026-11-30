"use client";

import { useEffect, useState } from "react";
import type { CallStatus } from "@/lib/call/useCall";
import type { Party } from "@/lib/deal/types";
import { getLanguage, type LanguageCode } from "@/lib/languages";

interface Props {
  status: CallStatus;
  /** What to do next, shown when nothing is happening. */
  guide: string;
  silentLanguages: LanguageCode[];
  latencyMs: number | null;
  actions: { label: string; onClick: () => void; primary?: boolean }[];
}

const name = (party: Party) => (party === "seller" ? "seller" : "buyer");

function working(status: CallStatus): string | null {
  switch (status.kind) {
    case "listening":
      return `Listening to the ${name(status.party)}…`;
    case "understanding":
      return "Understanding…";
    case "speaking":
      return `Speaking to the ${name(status.to)}…`;
    default:
      return null;
  }
}

/** Seconds in the current state, so a slow step never looks frozen. */
function useElapsed(key: string, running: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    setSeconds(0);
    if (!running) return;
    const startedAt = Date.now();
    const timer = setInterval(() => setSeconds((Date.now() - startedAt) / 1000), 200);
    return () => clearInterval(timer);
  }, [key, running]);
  return seconds;
}

export function StatusStrip({ status, guide, silentLanguages, latencyMs, actions }: Props) {
  const doing = working(status);
  const elapsed = useElapsed(JSON.stringify(status), doing !== null);
  return (
    <footer className="sticky bottom-0 z-10 flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 bg-ink px-4 py-2 text-sm text-white sm:px-6">
      <span aria-hidden="true" className={`size-3 rounded-full ${doing ? "bg-notice-edge motion-safe:animate-pulse" : "bg-white/50"}`} />
      <p role="status" className="font-semibold">{doing ?? guide}</p>
      {doing && elapsed >= 1 && <span aria-hidden="true" className="tabular-nums text-white/75">{elapsed.toFixed(1)} s</span>}
      {actions.map(({ label, onClick, primary }) => (
        <button
          key={label}
          type="button"
          onClick={onClick}
          className={`rounded px-3 py-1 font-semibold ${primary ? "bg-white text-ink" : "border border-white/60"}`}
        >
          {label}
        </button>
      ))}
      {latencyMs !== null && <span className="tabular-nums text-white/75">Last reply {Math.round(latencyMs)} ms</span>}
      {silentLanguages.length > 0 && (
        <p className="text-white/75">
          No {silentLanguages.map((code) => getLanguage(code).name).join(" or ")} voice in this browser, showing text.
        </p>
      )}
    </footer>
  );
}
