"use client";

import { useEffect, useRef } from "react";
import type { TranscriptEntry } from "@/lib/call/useCall";
import type { Party } from "@/lib/deal/types";
import type { LanguageCode } from "@/lib/languages";
import { PEOPLE } from "@/lib/people";
import { SECONDARY } from "./Icons";

export function TranscriptDialog({ entries, languages, onClose }: { entries: TranscriptEntry[]; languages: Record<Party, LanguageCode>; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="transcript-title" className="m-auto max-h-[85dvh] w-[min(52rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl bg-surface p-6 text-ink backdrop:bg-ink/50">
      <div className="flex items-center justify-between gap-4">
        <h2 id="transcript-title" className="font-display text-xl font-bold">Call transcript</h2>
        <button type="button" onClick={() => dialog.current?.close()} className={SECONDARY}>Close</button>
      </div>
      <ol className="mt-4 divide-y divide-line-soft">
        {entries.map((entry) => (
          <li key={entry.id} className="grid gap-x-4 gap-y-1 py-2.5 sm:grid-cols-[4.5rem_1fr_1fr]">
            <span className={`text-sm font-semibold ${entry.who === "seller" ? "text-seller" : entry.who === "buyer" ? "text-buyer" : "text-muted"}`}>
              {entry.who === "setu" ? "Setu" : PEOPLE[entry.who].name}
            </span>
            <p lang={languages.seller}>{entry.seller}</p>
            <p lang={languages.buyer}>{entry.buyer}</p>
          </li>
        ))}
      </ol>
    </dialog>
  );
}
