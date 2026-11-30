"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createDeal } from "@/lib/deal/engine";
import { renderAction } from "@/lib/deal/lines";
import { checkedNumbers, numbersInRefs } from "./number-check";
import { otherParty, type Action, type DealState, type EngineResult, type Extraction, type Floors, type Party } from "@/lib/deal/types";
import { LABELS } from "@/lib/i18n/labels";
import { SETU_LINES } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";

export interface Caption {
  id: number;
  /** "rejected": the interpreter's sentence, shown but never spoken. */
  kind: "own" | "translated" | "setu" | "rejected" | "notice";
  text: string;
  language: LanguageCode;
  /** The speaker's own words, under a translation. */
  original?: { text: string; language: LanguageCode };
  /** Numbers that were compared with the transcript, ready to show. */
  checked?: string[];
  /** The translation was replaced by the deal card's values. */
  corrected?: boolean;
  /** How a Setu line is shown: a question to answer, a request to repeat, or information. */
  tone?: "ask" | "held" | "repeat" | "info";
}

/** Setu could not make out a turn and is waiting for that side to say it again. */
export interface Repeat {
  party: Party;
  reason: string;
  moveCloser: boolean;
}

export interface TurnDetails {
  extraction?: Extraction;
  /** Why a turn was not caught, e.g. "0.4 s, too quiet". */
  reason?: string;
}

/** One line of the bilingual transcript. Never contains seller-only warnings. */
export interface TranscriptEntry {
  id: number;
  who: Party | "setu";
  seller?: string;
  buyer?: string;
}

export type CallStatus =
  | { kind: "ready" }
  | { kind: "agreeing" }
  | { kind: "listening" | "understanding"; party: Party }
  | { kind: "speaking"; to: Party };

export interface Voice {
  /** Resolves true if it was heard, false if it could only be shown. */
  speak: (text: string, language: LanguageCode, signal: AbortSignal) => Promise<boolean>;
  /** Fetches a line's audio early, so it plays without a gap. */
  prepare?: (text: string, language: LanguageCode) => void;
}

const isDelivery = (action: Action) =>
  action.type === "deliver" || action.type === "deliver_resolved" || action.type === "deliver_corrected";

interface CallView {
  deal: DealState;
  captions: Record<Party, Caption[]>;
  transcript: TranscriptEntry[];
  status: CallStatus;
  hint: { party: Party; text: string } | null;
  /** The side whose last line could not be voiced, so its caption is shown large. */
  textOnly: Party | null;
  /** Languages this browser has no voice for. */
  silentLanguages: LanguageCode[];
  confirmedAt: number | null;
  repeat: Repeat | null;
  /** The final terms have been read out, so they have their own screen. */
  readBack: boolean;
}

const fresh = (): CallView => ({
  deal: createDeal(),
  captions: { seller: [], buyer: [] },
  transcript: [],
  status: { kind: "ready" },
  hint: null,
  textOnly: null,
  silentLanguages: [],
  confirmedAt: null,
  repeat: null,
  readBack: false,
});

/**
 * Runs a call on screen: shows what each side said, applies engine results and plays
 * Setu's lines in order. The sample deal and live mode both drive it.
 */
export function useCall(languages: Record<Party, LanguageCode>, voice: Voice) {
  const [view, setView] = useState(fresh);
  const dealRef = useRef(view.deal);
  const nextId = useRef(1);
  const abort = useRef(new AbortController());
  const speakingTo = useRef<Party | null>(null);

  const patch = useCallback((change: Partial<CallView>) => setView((current) => ({ ...current, ...change })), []);

  const stop = useCallback(() => {
    abort.current.abort();
    abort.current = new AbortController();
  }, []);

  const reset = useCallback((floors?: Floors) => {
    stop();
    const next = fresh();
    if (floors) next.deal = { ...next.deal, floors };
    dealRef.current = next.deal;
    setView(next);
  }, [stop]);

  useEffect(() => stop, [stop]);

  const setStatus = useCallback(
    (status: CallStatus) => {
      speakingTo.current = status.kind === "speaking" ? status.to : null;
      // A new line or a new turn: the large caption has done its job.
      if (status.kind === "ready" || status.kind === "agreeing") patch({ status });
      // Someone is speaking again, so the request to repeat is over.
      else patch({ status, textOnly: null, ...(status.kind === "listening" ? { repeat: null } : {}) });
    },
    [patch],
  );
  /** The voice service failed for the line being spoken. */
  const markTextOnly = useCallback(() => {
    const party = speakingTo.current;
    if (party) patch({ textOnly: party, hint: { party, text: "Voice unavailable, showing text" } });
  }, [patch]);
  const setHint = useCallback((hint: CallView["hint"]) => patch({ hint }), [patch]);

  const clearRepeat = useCallback(() => patch({ repeat: null }), [patch]);

  const caption = useCallback((party: Party, kind: Caption["kind"], text: string, language: LanguageCode, extra: Partial<Caption> = {}) => {
    const entry: Caption = { ...extra, id: nextId.current++, kind, text, language };
    setView((current) => ({ ...current, captions: { ...current.captions, [party]: [...current.captions[party], entry] } }));
  }, []);

  const record = useCallback((entry: Omit<TranscriptEntry, "id">) => {
    const id = nextId.current++;
    setView((current) => ({ ...current, transcript: [...current.transcript, { id, ...entry }] }));
  }, []);

  const play = useCallback(
    async (text: string, language: LanguageCode, signal: AbortSignal) => {
      const spoken = await voice.speak(text, language, signal);
      if (spoken || signal.aborted) return;
      setView((current) =>
        current.silentLanguages.includes(language)
          ? current
          : { ...current, silentLanguages: [...current.silentLanguages, language] },
      );
    },
    [voice],
  );

  /** Says one of Setu's lines to one side. */
  const setuSays = useCallback(
    async (party: Party, text: string, signal: AbortSignal, tone: Caption["tone"] = "info") => {
      if (signal.aborted) return;
      setStatus({ kind: "speaking", to: party });
      caption(party, "setu", text, languages[party], { tone });
      await play(text, languages[party], signal);
    },
    [caption, languages, play, setStatus],
  );

  const greet = useCallback(
    async (signal: AbortSignal) => {
      const greeting = (party: Party) => SETU_LINES[languages[party]].greeting;
      // Both sides see the AI disclosure at once, even if the spoken greeting is skipped.
      for (const party of ["seller", "buyer"] as const) caption(party, "setu", greeting(party), languages[party], { tone: "info" });
      record({ who: "setu", seller: greeting("seller"), buyer: greeting("buyer") });
      for (const party of ["seller", "buyer"] as const) voice.prepare?.(greeting(party), languages[party]);
      for (const party of ["seller", "buyer"] as const) {
        setStatus({ kind: "speaking", to: party });
        await play(greeting(party), languages[party], signal);
        if (signal.aborted) return;
      }
      setStatus({ kind: "agreeing" });
    },
    [caption, languages, play, record, setStatus, voice],
  );

  /** Shows an engine result and plays everything it calls for, in order. */
  const present = useCallback(
    async (result: EngineResult, speaker: Party, original: string, signal: AbortSignal, details: TurnDetails = {}) => {
      dealRef.current = result.state;
      patch({
        deal: result.state,
        hint: null,
        ...(result.state.phase === "negotiating" ? { readBack: false } : {}),
        ...(result.actions.some((action) => action.type === "deal_confirmed") ? { confirmedAt: Date.now() } : {}),
      });

      for (const action of result.actions) {
        if (!("silent" in action)) voice.prepare?.(renderAction(result.state, action, languages[action.to]), languages[action.to]);
      }

      const delivered = result.actions.find((action) => isDelivery(action));
      if (original) {
        const translated = delivered && renderAction(result.state, delivered, languages[delivered.to]);
        record({ who: speaker, [speaker]: original, ...(delivered && { [delivered.to]: translated }) });
      }

      for (const action of result.actions) {
        if ("silent" in action) continue; // Shown on the seller's screen from the deal itself.
        const text = renderAction(result.state, action, languages[action.to]);
        if (isDelivery(action)) {
          if (action.type === "deliver_corrected") caption(action.to, "rejected", action.original, languages[action.to]);
          setStatus({ kind: "speaking", to: action.to });
          const checked =
            action.type === "deliver"
              ? checkedNumbers(details.extraction, original, text, languages[action.to])
              : numbersInRefs(result.state, action.refs, languages[action.to]);
          caption(action.to, "translated", text, languages[action.to], {
            ...(original ? { original: { text: original, language: languages[otherParty(action.to)] } } : {}),
            checked,
            corrected: action.type === "deliver_corrected",
          });
          await play(text, languages[action.to], signal);
        } else {
          if (action.type === "didnt_catch") patch({ repeat: { party: action.to, reason: details.reason ?? "not clear", moveCloser: action.repeated } });
          if (action.type === "read_back") patch({ readBack: true });
          const held = result.state.held[action.to] !== null;
          if (held && action.type.startsWith("ask_")) {
            const other = otherParty(action.to);
            caption(other, "notice", LABELS[languages[other]].checking, languages[other]);
          }
          if (action.type === "didnt_catch") setHint({ party: action.to, text: action.repeated ? "Move closer to the mic" : "Didn't catch that" });
          record({ who: "setu", [action.to]: text });
          await setuSays(action.to, text, signal, action.type === "didnt_catch" ? "repeat" : action.type.startsWith("ask_") ? (held ? "held" : "ask") : "info");
        }
        if (signal.aborted) return;
      }
      setStatus({ kind: "ready" });
    },
    [caption, languages, patch, play, record, setHint, setStatus, setuSays, voice],
  );

  return {
    ...view,
    getDeal: useCallback(() => dealRef.current, []),
    getSignal: useCallback(() => abort.current.signal, []),
    stop, reset, setStatus, setHint, markTextOnly, clearRepeat, caption, play, greet, present, record,
  };
}

export type Call = ReturnType<typeof useCall>;
