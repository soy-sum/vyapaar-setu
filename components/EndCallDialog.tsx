"use client";

import { useEffect, useRef } from "react";
import { renderMissing } from "@/lib/deal/lines";
import { missingFields } from "@/lib/deal/state";
import type { DealState } from "@/lib/deal/types";
import { LABELS } from "@/lib/i18n/labels";
import type { LanguageCode } from "@/lib/languages";
import { PRIMARY } from "./Icons";

interface Props {
  deal: DealState;
  language: LanguageCode;
  onBack: () => void;
  onEnd: () => void;
}

/** Ending a call before both said yes would lose the deal, so ask first. In the seller's language. */
export function EndCallDialog({ deal, language, onBack, onEnd }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const labels = LABELS[language];
  const missing = missingFields(deal).map((field) => renderMissing(deal, field, language));
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      onClose={onBack}
      lang={language}
      aria-labelledby="end-title"
      className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-2xl bg-surface p-6 text-ink backdrop:bg-ink/50"
    >
      <h2 id="end-title" className="font-display text-xl font-bold">{labels.notConfirmed}</h2>
      <p className="mt-3">{missing.length > 0 ? `${labels.stillOpen}: ${missing.join(", ")}` : labels.waitingBoth}</p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onEnd} className="min-h-11 px-4 py-2 text-muted underline">{labels.endWithout}</button>
        <button type="button" onClick={() => dialog.current?.close()} className={PRIMARY}>{labels.backToCall}</button>
      </div>
    </dialog>
  );
}
