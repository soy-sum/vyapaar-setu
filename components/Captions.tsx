"use client";

import { useEffect, useRef } from "react";
import type { Caption, Repeat } from "@/lib/call/useCall";
import { otherParty, type Party } from "@/lib/deal/types";
import { LABELS } from "@/lib/i18n/labels";
import { SETU_LINES } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";
import { PEOPLE } from "@/lib/people";
import { Chip, TickIcon } from "./Icons";

interface Props {
  party: Party;
  language: LanguageCode;
  captions: Caption[];
  repeat: Repeat | null;
  /** The newest line could not be voiced, so it is shown extra large. */
  large: boolean;
}

const centred = (caption: Caption) => caption.kind === "notice" || (caption.kind === "setu" && caption.tone === "info");

function Bubble({ caption, party, newest, large }: { caption: Caption; party: Party; newest: boolean; large: boolean }) {
  const other = PEOPLE[otherParty(party)].name;
  const size = newest && large ? "text-2xl font-semibold" : newest ? "text-[21px]" : "text-[20px]";
  const ring = newest ? "ring-2 ring-seller-ring" : "";

  if (centred(caption)) {
    return (
      <p lang={caption.language} className={`mx-auto max-w-[92%] rounded-2xl border border-line bg-neutral px-4 py-2 text-center text-muted ${newest && large ? "text-2xl font-semibold" : newest ? "text-base" : "text-[15px]"}`}>
        {caption.text}
      </p>
    );
  }

  if (caption.kind === "own") {
    return (
      <p
        lang={caption.language}
        className={`max-w-[86%] rounded-2xl px-4 py-2.5 leading-[1.45] text-white ${size} ${ring} ml-auto rounded-br ${party === "seller" ? "bg-seller" : "bg-buyer"}`}
      >
        {caption.text}
      </p>
    );
  }

  if (caption.kind === "setu") {
    const asking = caption.tone === "ask" || caption.tone === "held";
    return (
      <div
        className={`max-w-[86%] rounded-2xl rounded-bl border px-4 py-2.5 ${ring} ${
          asking ? `border-attention-edge bg-attention text-attention-strong ${newest ? "animate-pulse-twice" : ""}` : "border-line bg-surface text-ink"
        }`}
      >
        <p className={`text-xs font-medium ${asking ? "text-attention-ink" : "text-muted"}`} lang="en">
          {caption.tone === "held" ? `Setu · held from ${other} until you answer` : asking ? "Setu · asking you" : "Setu · only to you"}
        </p>
        <p lang={caption.language} className={`leading-[1.45] ${size}`}>{caption.text}</p>
      </div>
    );
  }

  if (caption.kind === "rejected") {
    return (
      <div className="max-w-[86%] rounded-2xl rounded-bl border border-dashed border-line bg-neutral px-4 py-2 text-[15px] text-muted">
        <p className="text-xs font-semibold">
          {LABELS[caption.language].numbersCorrected}
          {caption.language !== "en-IN" && <span lang="en"> · numbers corrected</span>}
        </p>
        <p lang={caption.language}>{caption.text}</p>
      </div>
    );
  }

  return (
    <div className={`max-w-[86%] rounded-2xl rounded-bl border border-line bg-paper px-4 py-2.5 ${ring}`}>
      <p className="text-xs text-muted" lang="en">{other} said{newest ? " · just now" : ""}</p>
      <p lang={caption.language} className={`leading-[1.45] ${size}`}>{caption.text}</p>
      {caption.original && (
        <p lang={caption.original.language} className="mt-1 text-[15px] leading-snug text-muted">{caption.original.text}</p>
      )}
      {caption.corrected ? (
        <p className="mt-1.5"><Chip tone="neutral">Numbers corrected from deal record</Chip></p>
      ) : (
        caption.checked && caption.checked.length > 0 && (
          <p className="mt-1.5 flex items-start gap-1 text-xs font-semibold text-good-ink">
            <TickIcon className="size-4 animate-tick" />
            <span><span lang="en">Numbers checked: </span>{caption.checked.join(" · ")}</span>
          </p>
        )
      )}
    </div>
  );
}

export function Captions({ party, language, captions, repeat, large }: Props) {
  const list = useRef<HTMLOListElement>(null);
  // Information in the middle never counts as the newest thing that was said.
  const newestIndex = captions.findLastIndex((caption) => !centred(caption));

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [captions.length, large, repeat]);

  // Cards below grow during the call; keep the newest bubble in view when they do.
  useEffect(() => {
    const element = list.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => element.scrollTo({ top: element.scrollHeight }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <ol
      ref={list}
      tabIndex={0}
      aria-label={`${PEOPLE[party].name}'s captions`}
      aria-live="polite"
      className="flex h-80 flex-col gap-3 overflow-y-auto px-1 py-3 lg:h-auto lg:min-h-40 lg:flex-1 lg:basis-0"
    >
      {captions.length === 0 && <li className="m-auto text-center text-sm text-muted">Captions will appear here as each side speaks.</li>}
      {captions.map((caption, index) => {
        const age = newestIndex - index;
        const last = index === captions.length - 1;
        return (
          <li key={caption.id} className={`flex ${last || age <= 0 ? "" : age === 1 ? "opacity-70" : "opacity-55"}`}>
            <Bubble caption={caption} party={party} newest={index === newestIndex || (last && centred(caption))} large={large && last} />
          </li>
        );
      })}
      {repeat && (
        <li className="flex flex-col items-center gap-1 text-center">
          {repeat.party === party ? (
            <>
              <Chip tone="neutral">Didn&apos;t catch that · {repeat.reason}</Chip>
              <p className="text-sm text-muted">
                <span lang={language}>{repeat.moveCloser ? SETU_LINES[language].moveCloser : LABELS[language].holdHint}</span>
                {language !== "en-IN" && <span> · {repeat.moveCloser ? "Move closer to the mic" : "Hold the button while you speak"}</span>}
              </p>
            </>
          ) : (
            <Chip tone="neutral">Setu is asking {PEOPLE[repeat.party].name} to repeat · nothing sent to you</Chip>
          )}
        </li>
      )}
    </ol>
  );
}
