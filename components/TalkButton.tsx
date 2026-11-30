import { getLanguage, htmlLang, type LanguageCode } from "@/lib/languages";
import type { Party } from "@/lib/deal/types";

export type TalkState = "normal" | "next" | "waiting" | "listening";

interface Props {
  party: Party;
  language: LanguageCode;
  state: TalkState;
  /** Small English line under the native label. */
  note: string;
  onPress: () => void;
}

/** In the sample deal one press plays the line. Recording is added in the live step. */
export function TalkButton({ party, language, state, note, onPress }: Props) {
  const { talk } = getLanguage(language);
  const color = party === "seller" ? "bg-seller" : "bg-buyer";
  const look = {
    normal: color,
    next: `${color} ring-4 ring-notice-edge ring-offset-2 motion-safe:animate-pulse`,
    waiting: "cursor-not-allowed bg-[#8f9aa8]",
    listening: "bg-alert-ink",
  }[state];
  return (
    <button
      type="button"
      // Stays focusable while waiting, so keyboard users keep their place.
      aria-disabled={state === "waiting" || state === "listening"}
      onClick={() => {
        if (state === "normal" || state === "next") onPress();
      }}
      className={`flex min-h-16 w-full items-center justify-center gap-3 rounded-xl px-5 py-3 text-lg font-semibold text-white select-none active:translate-y-px ${look}`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </svg>
      <span className="text-left leading-tight">
        <span lang={htmlLang(language)} className="block">{talk}</span>
        <span className="block text-sm font-normal" lang="en">{note}</span>
      </span>
    </button>
  );
}
