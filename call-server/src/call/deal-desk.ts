// The trust layer for a phone call: every turn goes through the prototype's deterministic
// deal engine, and what each person hears comes from the engine's actions and the
// prototype's templates (lib/deal/lines.ts, lib/i18n/setu-lines.ts). The LLM only
// understands the turn; it never decides a number, a unit or what happens next.
//
// Seller-only lines (floor nudges) are marked private and may only go to the seller's leg.

import { dealContext } from "@/lib/deal/context";
import { createDeal, didntCatch, pickProduct, processTurn, requestClose, skipTerm } from "@/lib/deal/engine";
import { renderAction, renderTerm, renderValue } from "@/lib/deal/lines";
import { hasNumbers } from "@/lib/deal/offers";
import { computeTotals } from "@/lib/deal/pricing";
import { changedFigures, creditDaysOf, missingFields } from "@/lib/deal/state";
import { buildCard, type CardContext, type LiveCard } from "@/lib/deal/card";
import { buildTrace, spokenFrom } from "./trace.js";
import { hasFigures } from "@/lib/deal/figures";
import type { Action as DealAction, DealRules, DealState, Extraction, Floors, GstRates, TermName, Turn as DealTurn } from "@/lib/deal/types";

/** What a phone call's deal starts with. All optional: without rules, the browser demo's rules apply. */
export interface DealSetup {
  floors?: Floors;
  rules?: DealRules;
  gstRates?: GstRates;
}
import { fill, SETU_LINES } from "@/lib/i18n/setu-lines";
import type { LanguageCode } from "@/lib/languages";
import type { ExtractInput } from "@/lib/providers/types";
import type { Leg } from "../telephony.js";
import { digitAnswer, yesNo } from "./answers.js";
import { other, type Output } from "./coordinator.js";

export { digitAnswer, yesNo };

export interface Interpreter {
  extract(input: ExtractInput): Promise<Extraction>;
  /** Which model answered the last turn, when there is a choice of models (race.ts). */
  lastAnswer?(): { model: string; ms: number; raced: boolean; models?: string[]; proposal?: Extraction | null; retried?: boolean } | null;
}

// ---- Yes and no ----------------------------------------------------------------------

const SAID_YES: Record<LanguageCode, string> = { "hi-IN": "हाँ।", "bn-IN": "হ্যাঁ।", "en-IN": "Yes.", "mr-IN": "होय.", "pa-IN": "ਹਾਂ।", "kn-IN": "ಹೌದು." };
const SAID_NO: Record<LanguageCode, string> = { "hi-IN": "नहीं।", "bn-IN": "না।", "en-IN": "No.", "mr-IN": "नाही.", "pa-IN": "ਨਹੀਂ।", "kn-IN": "ಇಲ್ಲ." };

/** A yes or no as an extraction, translated from fixed words, not by the LLM. */
export function answerExtraction(answer: "yes" | "no", transcript: string, listener: LanguageCode): Extraction {
  return {
    transcript_clean: transcript,
    translation: (answer === "yes" ? SAID_YES : SAID_NO)[listener],
    translation_english: answer === "yes" ? "Yes." : "No.",
    intent: answer === "yes" ? "confirm_yes" : "confirm_no",
    items: [],
    terms: { credit_days: null, freight_paid_by: null, delivery_days: null, gst: null, payment_terms: null, delivery_place: null },
    llm_confidence: 1,
    notes: "",
    numbers: "checked",
  };
}

// ---- Number check ----------------------------------------------------------------------

/** Below this confidence, a turn with figures is read back to its speaker before anyone else hears it. */
export const NUMBER_CHECK_BELOW = Number(process.env.NUMBER_CHECK_BELOW) || 0.85;

export function needsNumberCheck(extraction: Extraction): boolean {
  return hasNumbers(extraction) && extraction.llm_confidence < NUMBER_CHECK_BELOW;
}

const CHECK_QUESTION: Record<LanguageCode, string> = {
  "hi-IN": "{numbers}। क्या यह सही है? हाँ या ना बोलिए, या 1 या 2 दबाइए।",
  "bn-IN": "{numbers}। এটা কি ঠিক? হ্যাঁ বা না বলুন, অথবা 1 বা 2 টিপুন।",
  "en-IN": "{numbers}. Is that right? Say yes or no, or press 1 or 2.",
  "mr-IN": "{numbers}. हे बरोबर आहे का? होय किंवा नाही म्हणा, किंवा 1 किंवा 2 दाबा.",
  "pa-IN": "{numbers}। ਕੀ ਇਹ ਠੀਕ ਹੈ? ਹਾਂ ਜਾਂ ਨਾ ਬੋਲੋ, ਜਾਂ 1 ਜਾਂ 2 ਦਬਾਓ।",
  "kn-IN": "{numbers}. ಇದು ಸರಿಯೇ? ಹೌದು ಅಥವಾ ಇಲ್ಲ ಎನ್ನಿ, ಅಥವಾ 1 ಅಥವಾ 2 ಒತ್ತಿ.",
};

/** The figures understood from a turn, in the speaker's language, from templates. */
export function understoodNumbers({ items, terms }: Extraction, language: LanguageCode): string {
  const parts = [
    ...items.flatMap((item) => {
      const numbers = [
        item.quantity === null ? null : renderValue({ lineId: "", field: "quantity" }, { amount: item.quantity, unit: item.quantity_unit }, language),
        item.price === null ? null : renderValue({ lineId: "", field: "price" }, { amount: item.price, unit: item.price_unit }, language),
      ].filter((part): part is string => part !== null);
      if (numbers.length === 0) return [];
      const label = [item.product_code, item.size_mm && `${item.size_mm} mm`].filter(Boolean).join(" ");
      return [[label, ...numbers].filter(Boolean).join(", ")];
    }),
    ...(terms.credit_days === null ? [] : [renderTerm("creditDays", terms.credit_days, language)]),
    ...(terms.delivery_days === null ? [] : [renderTerm("deliveryDays", terms.delivery_days, language)]),
  ];
  return parts.join("; ");
}

export const numberCheckText = (extraction: Extraction, language: LanguageCode) =>
  fill(CHECK_QUESTION[language], { numbers: understoodNumbers(extraction, language) });

// ---- Engine actions → what each leg hears ---------------------------------------------

/** Text written for a screen, made easier to hear: "(E6013 2.5 mm)" → ", E6013 2.5 mm". */
export function forSpeech(text: string): string {
  return text.replace(/\s*\(([^)]*)\)/g, ", $1").replace(/\s+/g, " ").trim();
}

export function outputsFor(deal: DealState, actions: DealAction[], languages: Record<Leg, LanguageCode>): Output[] {
  const shared: Output[] = [];
  const privateNotes: Output[] = [];
  for (const action of actions) {
    const leg = action.to;
    const isPrivate = "silent" in action;
    // The floor and the seller's own notes are never spoken to the buyer.
    if (isPrivate && leg !== "seller") continue;
    const text =
      action.type === "didnt_catch"
        ? SETU_LINES[languages[leg]].didntCatch // "hold the phone closer" makes no sense on a call
        : forSpeech(renderAction(deal, action, languages[leg]));
    if (!text) continue;
    (isPrivate ? privateNotes : shared).push({ leg, text, ...(isPrivate ? { private: true } : {}) });
  }
  // A private note follows what the seller hears in the open, so it is heard in context.
  return [...shared, ...privateNotes];
}

// ---- The desk ----------------------------------------------------------------------------

export interface RecordEntry {
  seq: number;
  speaker: Leg | "agent1" | "agent2";
  visibility: "shared" | "seller_only";
  lang: LanguageCode;
  original: string;
  /** What the other side heard, in their language; null if they heard nothing (held or asked again). */
  translated: string | null;
  translatedLang: LanguageCode | null;
  at: string;
}

/** What was already said to the listener on the fast path (see fast-translate.ts). */
export interface EarlySpeech {
  /** The sentences spoken, joined. */
  text: string;
  /** Every sentence was spoken: the engine's own translation for this turn is then not repeated. */
  complete: boolean;
}

/** A result for a turn that is no longer current (superseded, timed out or already applied): dropped. */
export class StaleTurnError extends Error {
  constructor(readonly turnId: number) {
    super("STALE_TURN");
  }
}

export interface TurnResult {
  outputs: Output[];
  expect: Leg | null;
  finish: boolean;
  /** "Behind the call": what our code checked this turn (built after the fact; never changes the turn). */
  trace?: ReturnType<typeof buildTrace>;
}

export class DealDesk {
  deal: DealState;
  readonly record: RecordEntry[] = [];
  /** A turn whose figures its speaker must confirm before the engine sees it. */
  private check: { party: Leg; extraction: Extraction } | null = null;
  /** The last question Setu put to each side, so a bare answer is understood. */
  private lastQuestion: Record<Leg, DealAction | null> = { seller: null, buyer: null };
  private turnNo = 0;
  private readonly languages: Record<Leg, LanguageCode>;
  /** Who said no at the last read-back, until the next one starts (for the card's yes/no slots). */
  private readBackNo: Leg | null = null;
  /** Counts read-backs: the seller's Confirm counts once, for the read-back it was tapped on. */
  readBackVersion = 0;
  /** Was the deal being read back before the last change? (to count each new read-back once) */
  private noteReadBack(before: string): void {
    if (before !== "awaiting_confirmation" && this.deal.phase === "awaiting_confirmation") this.readBackVersion++;
  }

  /**
   * `setup`: the seller's floors (private), the phone rules with her defaults (SPEC 14.5), and
   * GST rates per product. Without rules the browser demo's rules apply.
   */
  constructor(languages: Record<Leg, LanguageCode>, private readonly interpreter: Interpreter, setup: DealSetup = {}) {
    this.languages = { ...languages };
    this.deal = { ...createDeal(), ...setup };
  }

  /** The seller picks which product an unmatched line is, on her card (13 Dec). Null if it is not waiting for one. */
  pick(lineId: string, choice: { product: string; sizeMm: number } | { keep: true }): TurnResult | null {
    const line = this.deal.lines.find((entry) => entry.id === lineId);
    if (!line?.unmatched) return null;
    const before = this.deal.phase;
    const { state, actions } = pickProduct(this.deal, lineId, choice);
    this.deal = state;
    this.noteReadBack(before);
    const outputs = outputsFor(state, actions, this.languages);
    for (const leg of ["seller", "buyer"] as Leg[]) {
      const question = actions.filter((a) => a.to === leg && (a.type.startsWith("ask_") || a.type === "read_back")).at(-1);
      if (question) this.lastQuestion[leg] = question;
    }
    for (const o of outputs) if (o.private && "text" in o) this.noteSeller(o.text);
    return { outputs, expect: null, finish: false };
  }

  /** The seller leaves a required term out (the Skip on the quotation card). */
  skip(term: TermName): TurnResult {
    const { state, actions } = skipTerm(this.deal, term);
    const before = this.deal.phase;
    this.deal = state;
    this.noteReadBack(before);
    const outputs = outputsFor(state, actions, this.languages);
    for (const leg of ["seller", "buyer"] as Leg[]) {
      const question = actions.filter((a) => a.to === leg && (a.type.startsWith("ask_") || a.type === "read_back")).at(-1);
      if (question) this.lastQuestion[leg] = question;
    }
    return { outputs, expect: null, finish: false };
  }

  /** The buyer chose another language in the opening. */
  setLanguage(leg: Leg, language: LanguageCode): void {
    this.languages[leg] = language;
  }

  /**
   * May this turn's translation be spoken before the engine's check (the fast path)? Only while
   * negotiating, when nothing is held or being asked, and when the transcript has no figures.
   */
  canSpeakEarly(speaker: Leg, text: string): boolean {
    const deal = this.deal;
    return (
      deal.phase === "negotiating" &&
      this.check === null &&
      this.lastQuestion[speaker] === null &&
      deal.asked === null &&
      deal.pending.length === 0 &&
      deal.held.seller === null &&
      deal.held.buyer === null &&
      !hasFigures(text)
    );
  }

  /** Whether this side was just asked a yes/no question (figure check or read-back). */
  private yesNoPending(leg: Leg): boolean {
    return this.check?.party === leg || this.deal.phase === "awaiting_confirmation";
  }

  /** After a second failure on a yes/no question, the keypad is offered. */
  private withKeypadHint(leg: Leg, result: TurnResult, repeated: boolean): TurnResult {
    if (repeated && this.yesNoPending(leg)) result.outputs.push({ leg, phrase: "keypadHint" });
    return result;
  }

  /** Speech was heard but nothing could be made of it (an empty transcript). */
  private unclear(speaker: Leg): TurnResult {
    const { state, actions } = didntCatch(this.deal, speaker);
    this.deal = state;
    const repeated = actions.some((a) => a.type === "didnt_catch" && a.repeated);
    return this.withKeypadHint(speaker, { outputs: outputsFor(state, actions, this.languages), expect: this.check?.party === speaker ? speaker : null, finish: false }, repeated);
  }

  /** Handles one turn. Throws if the interpreter fails, so the caller can retry or ask again. */
  /** The newest turn the call asked about, and the turns already applied to the deal (demo safety, 12 Dec). */
  private latestTurn = 0;
  private readonly applied = new Set<number>();

  /**
   * A turn's result may change the deal only if it is the newest turn asked about and was not
   * applied before; otherwise it is dropped. Turns without an id (tests, tools) are not checked.
   */
  private claim(turnId: number | undefined, signal?: AbortSignal): void {
    if (signal?.aborted) {
      // The turn's time ran out: this late result is dropped.
      if (turnId !== undefined) this.onStale?.(turnId);
      signal.throwIfAborted();
    }
    if (turnId === undefined) return;
    if (turnId !== this.latestTurn || this.applied.has(turnId)) {
      this.onStale?.(turnId);
      throw new StaleTurnError(turnId);
    }
    this.applied.add(turnId);
  }

  /** Told about each dropped result, for "Behind the call". Must not throw. */
  onStale?: (turnId: number) => void;

  async handle(speaker: Leg, text: string, digit?: string, signal?: AbortSignal, early?: Promise<EarlySpeech>, turnId?: number): Promise<TurnResult> {
    if (turnId !== undefined) this.latestTurn = Math.max(this.latestTurn, turnId);
    const listener = other(speaker);
    const answer = digitAnswer(digit) ?? (text ? yesNo(text) : null);

    if (this.check?.party === speaker && answer) {
      const { extraction } = this.check;
      this.check = null;
      this.claim(turnId, signal);
      if (answer === "no") {
        this.note(speaker, text || digit!, null, null);
        return { outputs: [{ leg: speaker, phrase: "repeat" }], expect: speaker, finish: false };
      }
      return this.apply(speaker, extraction, null, turnId, text || digit);
    }
    if (!text && !digit) return this.unclear(speaker);
    // Anything other than a yes or no replaces the turn that was being checked.
    if (this.check?.party === speaker) this.check = null;

    // A bare yes or no (or 1 / 2) answers the read-back without the interpreter.
    if (answer && this.deal.phase === "awaiting_confirmation") {
      this.claim(turnId, signal);
      return this.apply(speaker, answerExtraction(answer, text || digit!, this.languages[listener]), null, turnId, text || digit);
    }
    // A key with nothing to answer is ignored.
    if (!text) return { outputs: [], expect: null, finish: false };

    const extraction = await this.interpreter.extract({
      text,
      party: speaker,
      from: this.languages[speaker],
      to: this.languages[listener],
      context: dealContext(this.deal, speaker, this.lastQuestion[speaker]),
    });
    if (signal?.aborted) {
      // The answer came after the turn's time ran out: dropped, and counted for "Behind the call".
      if (turnId !== undefined) this.onStale?.(turnId);
      signal.throwIfAborted();
    }
    // The fast path's speech must be finished (or abandoned) before the engine's outputs are known.
    const spoken = early ? await early : null;
    // A late answer (the turn timed out, or a newer one began) must not change the deal.
    this.claim(turnId, signal);
    if (needsNumberCheck(extraction)) {
      this.check = { party: speaker, extraction };
      this.note(speaker, text, null, null);
      return { outputs: [{ leg: speaker, text: numberCheckText(extraction, this.languages[speaker]) }], expect: speaker, finish: false };
    }
    return this.apply(speaker, extraction, spoken, turnId, text);
  }

  private apply(speaker: Leg, extraction: Extraction, early: EarlySpeech | null = null, turnId?: number, transcript?: string): TurnResult {
    const turn: DealTurn = { id: `t${++this.turnNo}`, party: speaker, at: Date.now(), extraction };
    const dealBefore = this.deal;
    const wasReadingBack = this.deal.phase === "awaiting_confirmation";
    const before = this.deal.phase;
    let { state, actions } = processTurn(this.deal, turn);
    if (state.phase === "awaiting_confirmation") this.readBackNo = null;
    else if (wasReadingBack && state.phase === "negotiating") this.readBackNo = speaker;
    // "Agreed" with every term settled: no need to also say "close the deal".
    if (state.phase === "negotiating" && extraction.intent === "accept" && state.pending.length === 0 && missingFields(state).length === 0) {
      const closing = requestClose(state, speaker);
      state = closing.state;
      actions = [...actions, ...closing.actions];
    }
    this.deal = state;
    this.noteReadBack(before);
    // Already heard in full on the fast path: the plain translation is not said twice. Anything
    // else the engine says (a question, a private note, the read-back) still follows.
    const listener = other(speaker);
    const said = early?.complete ? actions.filter((a) => !(a.type === "deliver" && a.to === listener)) : actions;
    const outputs = outputsFor(state, said, this.languages);
    for (const leg of ["seller", "buyer"] as Leg[]) {
      const question = actions.filter((a) => a.to === leg && (a.type.startsWith("ask_") || a.type === "read_back")).at(-1);
      if (question) this.lastQuestion[leg] = question;
      else if (leg === speaker) this.lastQuestion[leg] = null;
    }

    const heard = [
      ...(early?.text ? [early.text] : []),
      ...outputs.filter((o) => o.leg === other(speaker) && "text" in o && !o.private).map((o) => ("text" in o ? o.text : "")),
    ];
    const seq = this.record.length + 1;
    this.note(speaker, extraction.transcript_clean || "", heard.length ? heard.join(" ") : null, heard.length ? this.languages[other(speaker)] : null);
    for (const o of outputs) if (o.private && "text" in o) this.noteSeller(o.text);
    // Built after everything is decided, and guarded: a trace can never break a turn.
    let trace: TurnResult["trace"];
    try {
      const proposal = this.interpreter.lastAnswer?.()?.proposal ?? null;
      trace = buildTrace({
        turnId: turnId ?? 0, seq, speaker, language: this.languages[speaker], transcript: transcript || extraction.transcript_clean || "",
        before: dealBefore, after: state, actions, extraction, proposal,
        spoken: [
          ...(early?.text ? [{ leg: listener, text: early.text, source: "ai" as const }] : []),
          ...spokenFrom(said, (acts) => outputsFor(state, acts, this.languages)),
        ],
      });
    } catch {
      trace = undefined;
    }

    const confirmed = actions.some((a) => a.type === "deal_confirmed");
    if (confirmed) outputs.push({ leg: "seller", phrase: "goodbye" }, { leg: "buyer", phrase: "goodbye" });
    // After a question to one side, only that side may answer. The read-back goes to both.
    const asked = actions.filter((a) => a.type.startsWith("ask_")).map((a) => a.to);
    const expect = state.phase === "awaiting_confirmation" ? null : asked.length === 1 ? asked[0] : null;
    const repeated = actions.some((a) => a.type === "didnt_catch" && a.repeated);
    return this.withKeypadHint(speaker, { outputs, expect, finish: confirmed, ...(trace ? { trace } : {}) }, repeated);
  }

  private note(speaker: Leg, original: string, translated: string | null, translatedLang: LanguageCode | null) {
    this.record.push({ seq: this.record.length + 1, speaker, visibility: "shared", lang: this.languages[speaker], original, translated, translatedLang, at: new Date().toISOString() });
  }

  private noteSeller(text: string) {
    this.record.push({ seq: this.record.length + 1, speaker: "agent1", visibility: "seller_only", lang: this.languages.seller, original: text, translated: null, translatedLang: null, at: new Date().toISOString() });
  }

  /** The live quotation card for the seller's app (SPEC 14.6). Seller only: it has her floors. */
  card(context: Omit<CardContext, "readBackNo"> = {}): LiveCard {
    return buildCard(this.deal, { ...context, readBackNo: this.readBackNo, version: this.readBackVersion });
  }

  /** Only the shared part: what the buyer may see. */
  sharedRecord(): RecordEntry[] {
    return this.record.filter((entry) => entry.visibility === "shared");
  }

  /**
   * Final terms for the app, the deal record and the documents, built from the card only (no
   * floors): payment and its credit days, delivery place, what is still to agree, and every figure
   * that changed (old, new, who, when).
   */
  finalTerms() {
    const { lines, terms, phase } = this.deal;
    return {
      phase,
      lines: lines.map((line) => ({ product: line.product, sizeMm: line.sizeMm, quantity: line.quantity.value, price: line.price.value })),
      terms: {
        creditDays: terms.creditDays.value,
        freightPaidBy: terms.freightPaidBy.value,
        deliveryDays: terms.deliveryDays.value,
        gst: terms.gst.value,
        paymentTerms: terms.paymentTerms.value,
        deliveryPlace: terms.deliveryPlace.value,
      },
      /** For the bill's due date: advance 0, on delivery the delivery days, credit its days. */
      creditDays: creditDaysOf(this.deal),
      stillToAgree: phase === "negotiating" ? missingFields(this.deal) : [],
      skipped: this.deal.skipped ?? [],
      changes: changedFigures(this.deal).map(({ ref, from, to, by, at }) => ({ ref, from, to, by, at: new Date(at).toISOString() })),
      totals: computeTotals(this.deal),
    };
  }
}
