import { getLanguage, htmlLang, type LanguageCode } from "@/lib/languages";
import type { Party } from "@/lib/deal/types";

/** Placeholder: push-to-talk recording is added in the voice step. */
export function TalkButton({ party, language, onPress }: { party: Party; language: LanguageCode; onPress: () => void }) {
  const { talk } = getLanguage(language);
  return (
    <button
      type="button"
      onClick={onPress}
      className={`flex min-h-16 w-full items-center justify-center gap-3 rounded-xl px-5 py-3 text-lg font-semibold text-white select-none active:translate-y-px ${
        party === "seller" ? "bg-seller" : "bg-buyer"
      }`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </svg>
      <span lang={htmlLang(language)}>{talk}</span>
      {language !== "en-IN" && <span className="text-sm font-normal">Hold to talk</span>}
    </button>
  );
}
