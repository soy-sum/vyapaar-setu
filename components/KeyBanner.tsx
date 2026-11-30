export type Mode = "checking" | "live" | "no_key" | "offline";

const MESSAGES: Record<Mode, string> = {
  checking: "Checking for API keys…",
  live: "Live",
  no_key: "No API key set: add keys in Settings or .env, or try the sample deal",
  offline: "Could not reach the app server. Reload the page, or try the sample deal.",
};

function message(mode: Mode, present: Props["present"]): string {
  if (mode === "no_key" && present.sarvam) return "Almost ready: the LLM key, provider or model is missing. Add it in Settings, or try the sample deal.";
  if (mode === "no_key" && present.llm) return "Almost ready: the Sarvam key is missing. Add it in Settings, or try the sample deal.";
  return MESSAGES[mode];
}

const BUTTON = "rounded border border-current px-3 py-1 font-semibold";

interface Props {
  mode: Mode;
  sample: boolean;
  present: { sarvam: boolean; llm: boolean };
  limitReached: boolean;
  onOpenSettings: () => void;
  onStartSample: () => void;
  onExitSample: () => void;
}

export function KeyBanner({ mode, sample, present, limitReached, onOpenSettings, onStartSample, onExitSample }: Props) {
  const tone = sample
    ? "bg-seller-soft text-seller"
    : mode === "live" && !limitReached
      ? "bg-buyer-soft text-buyer"
      : mode === "checking"
        ? "bg-white text-muted"
        : "bg-notice text-notice-ink";
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm sm:px-6 ${tone}`}>
      <p role="status" className="font-semibold">
        {sample
          ? "Sample deal — scripted conversation, no API key needed."
          : limitReached
            ? "Live: the turn limit for this session is reached. The sample deal has no limit."
            : message(mode, present)}
      </p>
      <div className="flex flex-wrap gap-2">
        {sample ? (
          <>
            <button type="button" onClick={onStartSample} className={BUTTON}>Restart</button>
            <button type="button" onClick={onExitSample} className={BUTTON}>Exit sample</button>
          </>
        ) : (
          <>
            <button type="button" onClick={onStartSample} className="rounded bg-seller px-3 py-1 font-semibold text-white">
              Try the sample deal (no key needed)
            </button>
            {mode === "no_key" && <button type="button" onClick={onOpenSettings} className={BUTTON}>Add keys</button>}
          </>
        )}
      </div>
    </div>
  );
}
