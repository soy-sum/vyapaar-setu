import type { CallStatus } from "@/lib/call/useCall";
import { getLanguage, type LanguageCode } from "@/lib/languages";
import type { Party } from "@/lib/deal/types";

const NAMES: Record<Party, string> = { seller: "seller", buyer: "buyer" };

function message(status: CallStatus, next: Party | null, finished: boolean): string {
  switch (status.kind) {
    case "listening":
      return `Listening to the ${NAMES[status.party]}…`;
    case "understanding":
      return "Understanding…";
    case "speaking":
      return `Speaking to the ${NAMES[status.to]}…`;
    case "agreeing":
      return `Waiting for both to agree. Press the ${next ? NAMES[next] : "highlighted"} button, or Start.`;
    case "ready":
      if (finished) return "Deal confirmed. The seller can approve and send the quotation.";
      return next ? `Press the ${NAMES[next]}'s talk button to continue.` : "Ready";
  }
}

interface Props {
  status: CallStatus;
  next: Party | null;
  finished: boolean;
  silentLanguages: LanguageCode[];
  onSkip: (() => void) | null;
  onAgree: (() => void) | null;
}

export function StatusStrip({ status, next, finished, silentLanguages, onSkip, onAgree }: Props) {
  const working = status.kind === "listening" || status.kind === "understanding" || status.kind === "speaking";
  const button = "rounded border border-white/60 px-3 py-1 font-semibold";
  return (
    <footer className="sticky bottom-0 z-10 flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 bg-ink px-4 py-2 text-sm text-white sm:px-6">
      <span aria-hidden="true" className={`size-3 rounded-full ${working ? "bg-notice-edge motion-safe:animate-pulse" : "bg-white/50"}`} />
      <p role="status" className="font-semibold">{message(status, next, finished)}</p>
      {onAgree && <button type="button" onClick={onAgree} className={button}>Start</button>}
      {onSkip && working && <button type="button" onClick={onSkip} className={button}>Skip this line</button>}
      {silentLanguages.length > 0 && (
        <p className="text-white/75">
          No {silentLanguages.map((code) => getLanguage(code).name).join(" or ")} voice in this browser, showing text.
        </p>
      )}
    </footer>
  );
}
