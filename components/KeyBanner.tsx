export type Mode = "checking" | "live" | "no-key" | "offline";

const MESSAGES: Record<Mode, string> = {
  checking: "Checking for API keys…",
  live: "Live",
  "no-key": "No API key set: add keys in Settings or .env, or try the sample deal",
  offline: "Could not reach the app server. Reload the page to try again.",
};

export function KeyBanner({ mode, onOpenSettings }: { mode: Mode; onOpenSettings: () => void }) {
  const tone =
    mode === "live" ? "bg-buyer-soft text-buyer" : mode === "checking" ? "bg-white text-muted" : "bg-notice text-notice-ink";
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm sm:px-6 ${tone}`}>
      <p role="status" className="font-semibold">
        {MESSAGES[mode]}
      </p>
      {mode === "no-key" && (
        <div className="flex gap-2">
          <button type="button" onClick={onOpenSettings} className="rounded border border-current px-3 py-1 font-semibold">
            Add keys
          </button>
          <button type="button" disabled className="rounded border border-current px-3 py-1 opacity-70">
            Sample deal (coming soon)
          </button>
        </div>
      )}
    </div>
  );
}
