"use client";

import { useEffect, useState } from "react";
import type { CallStatus } from "@/lib/call/useCall";
import type { Party } from "@/lib/deal/types";
import { getLanguage, type LanguageCode } from "@/lib/languages";
import { PEOPLE } from "@/lib/people";
import { Waveform } from "./Icons";

interface Props {
  status: CallStatus;
  languages: Record<Party, LanguageCode>;
  /** What to do next, shown when nothing is happening. */
  guide: string;
  silentLanguages: LanguageCode[];
  actions: { label: string; onClick: () => void; primary?: boolean }[];
  /** Null when there is nothing to time, as in the sample deal. */
  timing: { open: boolean; lastMs: number | null; onToggle: () => void } | null;
}

function working(status: CallStatus, languages: Record<Party, LanguageCode>): string | null {
  switch (status.kind) {
    case "listening":
      return `Listening to ${PEOPLE[status.party].name} in ${getLanguage(languages[status.party]).native}`;
    case "understanding":
      return `Understanding ${PEOPLE[status.party].name}…`;
    case "speaking":
      return `Setu is speaking to ${PEOPLE[status.to].name} in ${getLanguage(languages[status.to]).native}`;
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

const BUTTON = "min-h-9 rounded-[10px] px-3 py-1 font-medium";

export function StatusStrip({ status, languages, guide, silentLanguages, actions, timing }: Props) {
  const doing = working(status, languages);
  const elapsed = useElapsed(JSON.stringify(status), doing !== null);
  return (
    <footer className="sticky bottom-0 z-10 flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 bg-ink px-4 py-2 text-sm text-white sm:px-6">
      <Waveform active={status.kind === "speaking"} />
      <p role="status" className="font-medium">{doing ?? guide}</p>
      {doing && elapsed >= 1 && <span aria-hidden="true" className="tabular-nums text-white/70">{elapsed.toFixed(1)} s</span>}
      {silentLanguages.length > 0 && (
        <span className="text-white/70">No {silentLanguages.map((code) => getLanguage(code).name).join(" or ")} voice in this browser, showing text</span>
      )}
      <span className="ml-auto flex flex-wrap items-center gap-2">
        {actions.map(({ label, onClick, primary }) => (
          <button key={label} type="button" onClick={onClick} className={`${BUTTON} ${primary ? "bg-white text-ink" : "border border-white/40"}`}>
            {label}
          </button>
        ))}
        {timing && (
          <button type="button" aria-expanded={timing.open} onClick={timing.onToggle} className={`${BUTTON} border border-white/40 tabular-nums`}>
            Timing{timing.lastMs !== null && ` · last turn ${(timing.lastMs / 1000).toFixed(1)} s`}
          </button>
        )}
      </span>
    </footer>
  );
}
