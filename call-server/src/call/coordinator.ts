// The call's state machine (SPEC-phone-calls 4.2). Plain code: no AI decides who speaks or
// what happens next. `step` is pure: it takes the state and one event and returns the new
// state and the actions for the runner to carry out. The runner feeds results back as events.
//
// It knows nothing about deals: the session interprets each turn (speech, the deal engine,
// the read-back) and hands back what each leg should hear. The buyer's opening (AI
// disclosure, language check, consent) is handled here, from fixed words and keys only.

import type { LanguageCode } from "@/lib/languages";
import type { Leg, LegEvent } from "../telephony.js";
import { chooseLanguage, digitAnswer, languageChoices, yesNo } from "./answers.js";
import type { PhraseKey } from "./phrases.js";

/** Tries before the opening gives up on an unclear answer. */
const OPENING_TRIES = 3;

export type Phase =
  | "idle"
  | "dialing_seller"
  | "dialing_buyer" // the seller hears "calling the buyer" while this rings
  | "buyer_language" // disclosure and "shall we speak in Bengali?"
  | "buyer_consent" // "this call is assisted by AI that translates. OK?"
  | "buyer_opening" // both are told the other is on the line
  | "listening"
  | "interpreting"
  | "speaking"
  | "ending"
  | "ended";

export type EndReason =
  | "confirmed"
  | "seller_no_answer"
  | "buyer_no_answer"
  | "buyer_busy"
  | "buyer_declined"
  | "seller_hung_up"
  | "buyer_hung_up"
  | "seller_dropped"
  | "buyer_dropped";

export interface Turn {
  id: number;
  speaker: Leg;
  text: string;
  /** A keypad press instead of speech. */
  digit?: string;
}

/** What one leg hears as the result of a turn: a cached phrase or live text. */
export type Output = { leg: Leg; phrase: PhraseKey; private?: boolean } | { leg: Leg; text: string; private?: boolean };

export interface CoordinatorState {
  phase: Phase;
  turn: Turn | null;
  /** Marks we are waiting for: audio still playing on a leg. */
  playing: string[];
  /** Legs whose audio stream is open. */
  connected: Leg[];
  endReason: EndReason | null;
  /** What ends the call once the goodbye has played. */
  pendingEnd: EndReason | null;
  /** Only this leg may take the next turn (it was just asked something). */
  expect: Leg | null;
  /** The buyer's language: the saved one, then whatever the buyer chose. */
  buyerLanguage: LanguageCode;
  /** Keypad 1, 2, 3 in the language question. */
  choices: LanguageCode[];
  /** Unclear answers in the current opening step. */
  tries: number;
  /** Which language question was asked last. */
  languagePrompt: "languageCheck" | "languageChoices";
  /** A buyer whose language is confirmed: no language check, a one-line AI note with consent (SPEC 14.4). */
  returning: boolean;
  /**
   * Words said out of turn (12 Dec): while Setu waits on the other side, or translates or speaks
   * to someone else. Kept per leg, in order, and taken as that leg's next turn once the call is free.
   */
  queued: { leg: Leg; text: string }[];
  /** Who was told "one moment" while Setu waits on the other side (said once per wait). */
  waitTold: Leg | null;
  /** null until the buyer answers the consent question. */
  consent: boolean | null;
  nextId: number;
}

export type CoordinatorEvent =
  | { type: "start" }
  | { type: "leg"; leg: Leg; event: LegEvent }
  /** Speech (text), a key press (digit), or speech that could not be made out (unclear). */
  | { type: "transcript"; leg: Leg; text: string; digit?: string; unclear?: boolean }
  | { type: "interpreted"; turnId: number; outputs: Output[]; expect?: Leg | null; finish?: boolean }
  | { type: "interpret_failed"; turnId: number }
  /** The interpreter is slow: tell the speaker it is still coming. */
  | { type: "still_working"; turnId: number }
  | { type: "played"; leg: Leg; mark: string }
  /**
   * The seller acted on her card (tap Confirm, Skip a term). Taken like a turn of hers, only when
   * nobody is speaking or being translated; the session holds it until then.
   */
  | { type: "app_turn"; leg: Leg; key: string }
  /** A sentence of the fast-path translation (no figures), played while the turn is still being checked. */
  | { type: "early_speech"; turnId: number; leg: Leg; text: string };

export type Action =
  | { type: "dial"; leg: Leg }
  /** Work out the result of the seller's tap (no interpreter), then send "interpreted". */
  | { type: "app_turn"; turn: Turn; key: string }
  /** A fixed phrase, cached as audio. */
  | { type: "say"; leg: Leg; phrase: PhraseKey; mark: string }
  /** Live text in that leg's language. Private lines go only to the seller. */
  | { type: "speak"; leg: Leg; text: string; mark: string; turnId: number; private: boolean }
  | { type: "chime"; leg: Leg }
  | { type: "interpret"; turn: Turn }
  /** The buyer chose another language: speech services and phrases switch to it. */
  | { type: "set_language"; leg: "buyer"; language: LanguageCode }
  | { type: "hangup"; leg: Leg }
  | { type: "ended"; reason: EndReason };

export const other = (leg: Leg): Leg => (leg === "seller" ? "buyer" : "seller");

export function initialState(buyerLanguage: LanguageCode = "bn-IN", returning = false): CoordinatorState {
  return {
    phase: "idle", turn: null, playing: [], connected: [], endReason: null, pendingEnd: null, expect: null,
    buyerLanguage, choices: languageChoices(buyerLanguage), tries: 0, languagePrompt: "languageCheck", consent: null, returning, queued: [], waitTold: null, nextId: 1,
  };
}

/** Phases where a leg dropping is answered by telling the other side. */
const LIVE: Phase[] = ["buyer_language", "buyer_consent", "buyer_opening", "listening", "interpreting", "speaking"];
const OPENING: Phase[] = ["buyer_language", "buyer_consent"];

const playingOn = (state: CoordinatorState, leg: Leg) => state.playing.some((name) => name.startsWith(`${leg}-`));

/**
 * Whether a leg's words, though not its turn, are still heard and kept for later (12 Dec): during
 * a turn or while Setu waits on the other side, as long as nothing is playing to that leg (so
 * Setu never hears its own voice).
 */
export function mayQueue(state: CoordinatorState, leg: Leg): boolean {
  if (!["listening", "interpreting", "speaking"].includes(state.phase)) return false;
  return !playingOn(state, leg);
}

/** Whether a leg's voice is being listened to now; otherwise its recogniser hears silence. */
export function isOpen(state: CoordinatorState, leg: Leg): boolean {
  if (state.phase === "listening") return !state.expect || state.expect === leg;
  // In the opening only the buyer answers, once the question has finished playing.
  if (OPENING.includes(state.phase)) return leg === "buyer" && !playingOn(state, "buyer");
  return false;
}

export function step(state: CoordinatorState, event: CoordinatorEvent): { state: CoordinatorState; actions: Action[] } {
  const s: CoordinatorState = { ...state, playing: [...state.playing], connected: [...state.connected], queued: [...state.queued] };
  const actions: Action[] = [];
  const mark = (leg: Leg, what: string) => {
    const name = `${leg}-${what}-${s.nextId++}`;
    s.playing.push(name);
    return name;
  };
  const say = (leg: Leg, phrase: PhraseKey) => actions.push({ type: "say", leg, phrase, mark: mark(leg, phrase) });
  /** A leg takes the floor: its words are interpreted (a key or unclear speech is answered at once). */
  const startTurn = (leg: Leg, text: string, digit?: string, unclear?: boolean) => {
    const turn: Turn = { id: s.nextId++, speaker: leg, text, ...(digit ? { digit } : {}) };
    s.phase = "interpreting";
    s.turn = turn;
    s.expect = null;
    s.waitTold = null;
    if (!digit && !unclear) {
      actions.push({ type: "chime", leg });
      say(leg, "filler");
    }
    actions.push({ type: "interpret", turn });
  };
  /**
   * The call is free again: the oldest words kept from out of turn go next, all of that side's
   * kept words together. While Setu waits on one side, only that side's may go.
   */
  const takeQueued = () => {
    if (s.phase !== "listening" || s.queued.length === 0) return;
    const leg = s.expect ?? s.queued[0].leg;
    const mine = s.queued.filter((q) => q.leg === leg);
    if (mine.length === 0) return;
    s.queued = s.queued.filter((q) => q.leg !== leg);
    startTurn(leg, mine.map((q) => q.text).join(" "));
  };
  const end = (reason: EndReason) => {
    s.phase = "ended";
    s.endReason = reason;
    s.turn = null;
    for (const leg of s.connected) actions.push({ type: "hangup", leg });
    s.connected = [];
    actions.push({ type: "ended", reason });
  };
  /** Says goodbye (on one or both legs), then ends the call once it has played. */
  const endAfter = (leg: Leg, phrase: PhraseKey, reason: EndReason, also?: [Leg, PhraseKey]) => {
    s.phase = "ending";
    s.turn = null;
    s.expect = null;
    s.pendingEnd = reason;
    s.playing = [];
    say(leg, phrase);
    if (also) say(...also);
  };
  const askLanguage = (prompt: CoordinatorState["languagePrompt"]) => {
    s.languagePrompt = prompt;
    say("buyer", prompt);
  };
  const askConsent = () => {
    s.phase = "buyer_consent";
    s.tries = 0;
    say("buyer", "consent");
  };

  if (s.phase === "ended") {
    // A leg that connects after the call is over is hung up at once.
    if (event.type === "leg" && event.event === "connected") actions.push({ type: "hangup", leg: event.leg });
    return { state: s, actions };
  }

  switch (event.type) {
    case "start":
      if (s.phase !== "idle") break;
      s.phase = "dialing_seller";
      actions.push({ type: "dial", leg: "seller" });
      break;

    case "leg": {
      const { leg } = event;
      if (event.event === "answered") break;
      if (event.event === "connected") {
        if (!s.connected.includes(leg)) s.connected.push(leg);
        if (leg === "seller" && s.phase === "dialing_seller") {
          // Ring the buyer straight away; the greeting plays while it rings.
          s.phase = "dialing_buyer";
          say("seller", "callingBuyer");
          actions.push({ type: "dial", leg: "buyer" });
        } else if (leg === "buyer" && s.phase === "dialing_buyer") {
          // Disclosure and language first; the seller is told what is happening meanwhile.
          // A returning buyer, language already confirmed, hears one line: AI note and consent.
          s.tries = 0;
          s.playing = [];
          say("seller", "buyerAnswered");
          if (s.returning) {
            s.phase = "buyer_consent";
            say("buyer", "returningConsent");
          } else {
            s.phase = "buyer_language";
            askLanguage("languageCheck");
          }
        }
        break;
      }
      // The leg has gone: ended, no answer, busy or failed.
      s.connected = s.connected.filter((l) => l !== leg);
      if (s.phase === "ending") {
        // The other side hung up during the goodbye: finish now.
        if (s.connected.length === 0) end(s.pendingEnd ?? (leg === "seller" ? "seller_hung_up" : "buyer_hung_up"));
        break;
      }
      if (leg === "seller") {
        if (s.phase === "dialing_seller") end("seller_no_answer");
        else if (LIVE.includes(s.phase)) endAfter("buyer", "lineDropped", event.event === "ended" ? "seller_hung_up" : "seller_dropped");
        else end("seller_hung_up");
      } else if (s.phase === "dialing_buyer") {
        endAfter("seller", event.event === "busy" ? "buyerBusy" : "buyerNoAnswer", event.event === "busy" ? "buyer_busy" : "buyer_no_answer");
      } else if (LIVE.includes(s.phase)) {
        endAfter("seller", "lineDropped", event.event === "ended" ? "buyer_hung_up" : "buyer_dropped");
      }
      break;
    }

    case "transcript": {
      if (OPENING.includes(s.phase)) {
        // Only the buyer answers here: by key at any time, by voice once the question has played.
        if (event.leg !== "buyer" || (!event.digit && playingOn(s, "buyer"))) break;
        if (!event.digit && !event.unclear && !event.text.trim()) break;
        if (s.phase === "buyer_language") {
          const answer = event.unclear ? null : chooseLanguage(event.text, event.digit, s.buyerLanguage, s.choices);
          if (answer && "language" in answer) {
            if (answer.language !== s.buyerLanguage) {
              s.buyerLanguage = answer.language;
              actions.push({ type: "set_language", leg: "buyer", language: answer.language });
            }
            askConsent();
          } else if (++s.tries >= OPENING_TRIES) {
            askConsent(); // keep the saved language
          } else {
            askLanguage(answer ? "languageChoices" : s.languagePrompt);
          }
        } else {
          const answer = event.unclear ? null : (digitAnswer(event.digit) ?? yesNo(event.text));
          if (answer === "yes") {
            s.consent = true;
            s.phase = "buyer_opening";
            s.playing = [];
            say("buyer", "buyerHello");
            say("seller", "buyerJoined");
          } else if (answer === "no" || ++s.tries >= OPENING_TRIES) {
            // No consent, or still no clear yes after three tries: never relay without it.
            s.consent = false;
            endAfter("buyer", "consentDeclined", "buyer_declined", ["seller", "buyerDeclined"]);
          } else {
            say("buyer", s.tries >= 2 ? "keypadHint" : s.returning ? "returningConsent" : "consent");
          }
        }
        break;
      }
      const spoken = event.text.trim();
      // Out of turn (12 Dec): words said while it is not this side's turn are kept, not dropped,
      // and taken as its next turn. If Setu is waiting on the other side, this side hears once
      // that its words will follow.
      const outOfTurn = s.phase !== "listening" || (s.expect !== null && event.leg !== s.expect);
      if (outOfTurn) {
        if (spoken && !event.digit && ["listening", "interpreting", "speaking"].includes(s.phase)) {
          s.queued.push({ leg: event.leg, text: spoken });
          if (s.phase === "listening" && s.expect && s.waitTold !== event.leg) {
            s.waitTold = event.leg;
            say(event.leg, "waitTurn");
          }
        }
        break;
      }
      if (!spoken && !event.digit && !event.unclear) break;
      startTurn(event.leg, spoken, event.digit, event.unclear);
      break;
    }

    case "interpreted": {
      if (s.phase !== "interpreting" || s.turn?.id !== event.turnId) break;
      const turnId = s.turn.id;
      s.phase = "speaking";
      s.expect = event.expect ?? null;
      if (event.finish) s.pendingEnd = "confirmed";
      for (const output of event.outputs) {
        if ("phrase" in output) say(output.leg, output.phrase);
        else actions.push({ type: "speak", leg: output.leg, text: output.text, mark: mark(output.leg, "turn"), turnId, private: output.private === true });
      }
      if (s.playing.length === 0) return step(s, { type: "played", leg: "seller", mark: "" });
      break;
    }

    case "early_speech": {
      if (s.phase !== "interpreting" || s.turn?.id !== event.turnId) break;
      actions.push({ type: "speak", leg: event.leg, text: event.text, mark: mark(event.leg, "early"), turnId: event.turnId, private: false });
      break;
    }

    case "app_turn": {
      if (s.phase !== "listening") break;
      const turn: Turn = { id: s.nextId++, speaker: event.leg, text: "", digit: "app" };
      s.phase = "interpreting";
      s.turn = turn;
      s.expect = null;
      actions.push({ type: "app_turn", turn, key: event.key });
      break;
    }

    case "still_working": {
      if (s.phase !== "interpreting" || s.turn?.id !== event.turnId || s.turn.digit) break;
      say(s.turn.speaker, "stillWorking");
      break;
    }

    case "interpret_failed": {
      if (s.phase !== "interpreting" || s.turn?.id !== event.turnId) break;
      s.phase = "speaking";
      s.expect = s.turn.speaker;
      say(s.turn.speaker, "repeat");
      break;
    }

    case "played": {
      s.playing = s.playing.filter((name) => name !== event.mark);
      if (s.playing.length > 0) break;
      if (s.phase === "speaking" && s.pendingEnd === "confirmed") {
        end("confirmed");
      } else if (s.phase === "speaking" || s.phase === "buyer_opening") {
        s.phase = "listening";
        s.turn = null;
        takeQueued();
      } else if (s.phase === "ending") {
        end(s.pendingEnd ?? "seller_hung_up");
      }
      break;
    }
  }
  return { state: s, actions };
}
