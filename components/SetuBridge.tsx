import type { CallStatus, Repeat } from "@/lib/call/useCall";
import { otherParty, type Party } from "@/lib/deal/types";
import { getLanguage, type LanguageCode } from "@/lib/languages";
import { PEOPLE } from "@/lib/people";
import { ArrowIcon, PauseIcon, Waveform } from "./Icons";

interface Props {
  status: CallStatus;
  repeat: Repeat | null;
  languages: Record<Party, LanguageCode>;
  /** Whose answer Setu needs before it can pass anything on. */
  waitingFor: Party | null;
}

/** The dark column between the two halves: what Setu is doing, and in which direction. */
export function SetuBridge({ status, repeat, languages, waitingFor }: Props) {
  const speaking = status.kind === "speaking";
  const working = speaking || status.kind === "listening" || status.kind === "understanding";
  // While Setu asks for a repeat nothing crosses the bridge, even as it speaks.
  const paused = repeat !== null && status.kind !== "listening" && status.kind !== "understanding";
  const listener = status.kind === "speaking" ? status.to : status.kind === "listening" || status.kind === "understanding" ? otherParty(status.party) : null;
  const from = listener ? otherParty(listener) : null;

  const line = paused
    ? "Paused · waiting for a clear repeat"
    : status.kind === "speaking"
      ? `Speaking to ${PEOPLE[status.to].name}`
      : status.kind === "listening"
        ? `Listening to ${PEOPLE[status.party].name}`
        : status.kind === "understanding"
          ? "Understanding…"
          : status.kind === "agreeing"
            ? "Waiting for both to agree"
            : waitingFor
              ? `Held · waiting for ${PEOPLE[waitingFor].name}`
              : "Ready";

  return (
    <aside
      aria-label="Setu"
      className="flex min-h-24 flex-row items-center justify-center gap-4 bg-ink px-3 py-4 text-center text-white lg:min-h-0 lg:w-24 lg:flex-col lg:px-2"
    >
      <span
        className={`flex size-14 shrink-0 items-center justify-center rounded-full font-display text-sm font-semibold ${
          working && !paused ? "bg-seller" : "bg-paused"
        }`}
      >
        Setu
      </span>
      {paused ? <PauseIcon className="size-7 text-wave" /> : <Waveform active={speaking} />}
      {listener && from && !paused && (
        <span className="flex flex-row items-center gap-2 text-sm font-medium lg:flex-col">
          <span lang={languages[from]}>{getLanguage(languages[from]).native}</span>
          <span className="sr-only">to</span>
          <ArrowIcon className="size-5 text-wave" left={listener === "seller"} />
          <span lang={languages[listener]}>{getLanguage(languages[listener]).native}</span>
        </span>
      )}
      <span className="text-xs leading-snug text-white/85">{line}</span>
    </aside>
  );
}
