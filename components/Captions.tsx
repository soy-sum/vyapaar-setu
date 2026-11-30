"use client";

import { useEffect, useRef } from "react";
import type { Caption } from "@/lib/call/useCall";
import type { Party } from "@/lib/deal/types";
import { LABELS } from "@/lib/i18n/labels";

interface Props {
  party: Party;
  captions: Caption[];
  /** Show the newest line large, because it could not be voiced. */
  large: boolean;
}

export function Captions({ party, captions, large }: Props) {
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [captions.length, large]);

  if (captions.length === 0) {
    return (
      <div className="flex h-52 shrink-0 items-center justify-center rounded-xl border border-dashed border-line bg-white/50 p-4 text-center text-sm text-muted md:h-auto md:min-h-40 md:flex-1">
        Captions will appear here as each side speaks.
      </div>
    );
  }

  return (
    <ol
      ref={list}
      tabIndex={0}
      aria-label={`${party === "seller" ? "Seller" : "Buyer"} captions`}
      aria-live="polite"
      className="h-64 shrink-0 space-y-2 overflow-y-auto rounded-xl bg-white/60 p-3 md:h-auto md:min-h-40 md:flex-1 md:basis-0"
    >
      {captions.map((caption, index) => (
        <li key={caption.id} className={`flex ${caption.kind === "own" ? "justify-end" : "justify-start"}`}>
          <p
            lang={caption.language}
            className={`max-w-[88%] rounded-2xl px-4 py-2 leading-relaxed ${large && index === captions.length - 1 ? "text-2xl font-semibold ring-4 ring-notice-edge" : "text-lg"} ${
              caption.kind === "own"
                ? party === "seller" ? "bg-seller text-white" : "bg-buyer text-white"
                : caption.kind === "rejected"
                  ? "border border-dashed border-muted bg-page text-muted"
                : caption.kind === "setu"
                  ? "border border-ink/20 bg-ink text-white"
                  : "border border-line bg-white"
            }`}
          >
            {caption.kind === "setu" && <span className="mb-0.5 block text-xs font-semibold text-white/75" lang="en">Setu</span>}
            {caption.kind === "rejected" && (
              <span className="mb-0.5 block text-xs font-semibold">
                {LABELS[caption.language].numbersCorrected}
                {caption.language !== "en-IN" && <span lang="en"> · numbers corrected</span>}
              </span>
            )}
            {caption.text}
          </p>
        </li>
      ))}
    </ol>
  );
}
