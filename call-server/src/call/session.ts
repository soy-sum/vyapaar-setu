// One deal call: two phone legs, their speech services, the deal desk (engine + record),
// and the coordinator. It carries out the coordinator's actions and feeds results back in.

import type { LanguageCode } from "@/lib/languages";
import { bufferToPcm, pcmToBuffer, samplesToMs, silence, tone } from "../audio.js";
import { maskPhone } from "../config.js";
import { EndpointDetector } from "../endpoint.js";
import type { Log } from "../log.js";
import type { Leg, LegEvent, TelephonyAdapter } from "../telephony.js";
import { TurnTimer, type TurnTiming } from "../timing.js";
import { isOpen, mayQueue, initialState, other, step, type Action, type CoordinatorEvent, type CoordinatorState, type EndReason } from "./coordinator.js";
import { optionsText, PHRASES_FOR, phraseText, type PhraseKey } from "./phrases.js";
import { rms } from "../audio.js";
import type { Listener, Speech, Voice } from "./speech.js";
import { DealDesk, StaleTurnError, forSpeech, type DealSetup, type EarlySpeech, type Interpreter, type RecordEntry, type TurnResult } from "./deal-desk.js";
import { SentenceSplitter, safeToSpeakEarly, type FastInput } from "./fast-translate.js";
import { cardEvents, type CardContext, type CardEvent, type LiveCard } from "@/lib/deal/card";
import type { TraceSpoken, TurnTrace } from "@/lib/finale/trace";
import type { TermName } from "@/lib/deal/types";
import { missingFields } from "@/lib/deal/state";
import type { Floors } from "@/lib/deal/types";

export interface Person {
  name: string;
  phone: string;
  language: LanguageCode;
}

export interface SessionDeps {
  phone: TelephonyAdapter;
  speech: Speech;
  interpreter: Interpreter;
  log: Log;
  /** The seller's own floor prices; the catalogue's are used for anything missing. Seller only. */
  floors?: Floors;
  /** Phone rules with the seller's defaults, and GST rates per product (SPEC 14.5). */
  dealSetup?: Omit<DealSetup, "floors">;
  /** A buyer whose language is confirmed: shorter opening, no language check (SPEC 14.4). */
  returningBuyer?: boolean;
  /**
   * The last-resort deadline for interpreting one turn, after which the speaker is asked to
   * repeat (SPEC 14.9, agreed 10 Dec: 6 s). Slowness is handled before that by the backup model
   * (race.ts), which starts at 2.5 s; only a real error is tried again. Default 6 s.
   */
  interpretTimeoutMs?: number;
  /** After this long, the speaker hears "still translating" (SPEC 14.9: 2.5 s). Default 2.5 s. */
  stillWorkingAfterMs?: number;
  /** If Exotel never confirms a mark, we carry on this long after the audio should have ended. */
  markGraceMs?: number;
  /** Told about each new record line and phase change, to save them (Supabase). Never throw. */
  hooks?: SessionHooks;
  /** For the live card: GST type, validity, last rates to this buyer (seller only). */
  cardContext?: Omit<CardContext, "readBackNo">;
  /**
   * The fast path for turns without figures: a streamed, translation-only request. Without it,
   * every turn waits for the full check (as before 12 Dec).
   */
  fastTranslate?: (input: FastInput, onText: (chunk: string) => void, signal: AbortSignal) => Promise<void>;
  /** How long the full check waits for the fast path to finish speaking. Default 5 s. */
  fastWaitMs?: number;
}

/** What the seller's app shows while the call runs (SPEC 14.6): the card and who is talking. */
export interface LiveView {
  card: LiveCard;
  /** Who has the floor, for "You're speaking" / "Setu is translating…" (the app words it). */
  talk: { phase: CoordinatorState["phase"]; speaker: Leg | null; waitingFor: Leg | null };
  events: CardEvent[];
}

/** Why a tap on the card was not taken. */
export type TapRefused = "NOT_READING_BACK" | "ALREADY_CONFIRMED" | "STALE_VERSION" | "NOT_MISSING" | "NOT_UNMATCHED" | "CALL_ENDED";

export interface SessionHooks {
  record?(entry: RecordEntry): void;
  phase?(phase: CoordinatorState["phase"], dealPhase: string): void;
  /** The card or who is talking changed. */
  live?(view: LiveView): void;
  /** "Behind the call": a turn's trace, sent again as timings arrive. Called after the turn's work; never awaited. */
  trace?(trace: TurnTrace): void;
}

const CHIME = tone(160, 660, 0.15);
/** This much loud audio with an empty transcript counts as "could not make it out". */
const UNCLEAR_AFTER_MS = 600;

interface LegRuntime {
  listener?: Listener;
  voice?: Voice;
  detector: EndpointDetector;
  lastVoiceAt: number;
  /** Loud audio heard since the last transcript: enough means someone spoke, even if nothing was made out. */
  voicedMs: number;
  /** Audio is played one piece after another on each leg. */
  out: Promise<void>;
}

export class CallSession {
  state: CoordinatorState;
  readonly desk: DealDesk;
  readonly timings: TurnTiming[] = [];
  readonly startedAt = new Date();
  endedAt: Date | null = null;
  private readonly legs: Record<Leg, LegRuntime> = {
    seller: { detector: new EndpointDetector(), lastVoiceAt: 0, voicedMs: 0, out: Promise.resolve() },
    buyer: { detector: new EndpointDetector(), lastVoiceAt: 0, voicedMs: 0, out: Promise.resolve() },
  };
  /** Marks sent and not yet confirmed, with their fallback timers. */
  private readonly marks = new Map<string, { leg: Leg; timer: NodeJS.Timeout }>();
  private readonly timer = new TurnTimer();
  private onEnd: ((reason: EndReason) => void)[] = [];
  /** The seller's taps on her card, waiting for the call to be free. */
  private taps: { key: string; work: (turnId: number) => Promise<TurnResult> | TurnResult | null }[] = [];
  private tapNo = 0;
  private lastLive: { card: LiveCard; json: string } | null = null;

  readonly seller: Person;
  readonly buyer: Person;
  /** The buyer's language before the opening, as saved on their profile. */
  readonly savedBuyerLanguage: LanguageCode;

  constructor(readonly id: string, seller: Person, buyer: Person, private readonly deps: SessionDeps) {
    this.seller = { ...seller };
    this.buyer = { ...buyer };
    this.savedBuyerLanguage = buyer.language;
    this.state = initialState(buyer.language, deps.returningBuyer === true);
    this.desk = new DealDesk({ seller: seller.language, buyer: buyer.language }, deps.interpreter, { ...(deps.floors ? { floors: deps.floors } : {}), ...deps.dealSetup });
    this.desk.onStale = (turnId) => this.noteStale(turnId);
  }

  person(leg: Leg): Person {
    return leg === "seller" ? this.seller : this.buyer;
  }

  whenEnded(cb: (reason: EndReason) => void): void {
    this.onEnd.push(cb);
  }

  /** Synthesises this call's fixed phrases while the phones ring. */
  prepare(only?: Leg): void {
    for (const leg of only ? [only] : (["seller", "buyer"] as Leg[])) {
      for (const key of PHRASES_FOR[leg]) {
        this.deps.speech.phrase(this.text(key, leg), this.person(leg).language).catch((error) => this.deps.log.warn("phrase failed", { key, error: String(error) }));
      }
    }
  }

  start(): void {
    this.deps.log.info("deal call start", { session: this.id, seller: maskPhone(this.seller.phone), buyer: maskPhone(this.buyer.phone), languages: `${this.seller.language}→${this.buyer.language}` });
    this.prepare();
    this.dispatch({ type: "start" });
  }

  // ---- Inputs from the phone network -------------------------------------------------

  legEvent(leg: Leg, event: LegEvent): void {
    if (event === "connected") this.openLeg(leg);
    else if (event !== "answered") this.closeLeg(leg);
    this.dispatch({ type: "leg", leg, event });
  }

  audio(leg: Leg, pcm: Int16Array): void {
    const runtime = this.legs[leg];
    if (!runtime.listener) return;
    // Half-duplex: a leg's voice counts only while it may speak. Otherwise its recogniser
    // hears silence, so neither the other side nor our own playback is transcribed.
    if (!isOpen(this.state, leg)) {
      // Not this leg's turn: its words are still heard and kept for its next turn (12 Dec),
      // unless Setu's voice is playing to it.
      if (mayQueue(this.state, leg)) runtime.listener.send(pcmToBuffer(pcm));
      else runtime.listener.send(pcmToBuffer(silence(samplesToMs(pcm.length))));
      return;
    }
    runtime.listener.send(pcmToBuffer(pcm));
    if (rms(pcm) >= 0.02) runtime.voicedMs += samplesToMs(pcm.length);
    const before = runtime.detector.lastVoiceMs;
    runtime.detector.push(pcm);
    if (runtime.detector.lastVoiceMs !== before) runtime.lastVoiceAt = Date.now();
  }

  mark(leg: Leg, name: string): void {
    this.confirmMark(leg, name);
  }

  // ---- The loop ------------------------------------------------------------------------

  /** A keypad press: 1 = yes, 2 = no; in the language question, 1 to 3 pick a language. */
  dtmf(leg: Leg, digit: string): void {
    if (["1", "2", "3"].includes(digit)) this.dispatch({ type: "transcript", leg, text: "", digit });
  }

  /** A final transcript. An empty one after real speech means "could not make it out". */
  private heard(leg: Leg, text: string): void {
    const runtime = this.legs[leg];
    const spoke = runtime.voicedMs >= UNCLEAR_AFTER_MS;
    runtime.voicedMs = 0;
    if (text.trim()) this.dispatch({ type: "transcript", leg, text });
    else if (spoke && isOpen(this.state, leg)) this.dispatch({ type: "transcript", leg, text: "", unclear: true });
  }

  dispatch(event: CoordinatorEvent): void {
    const before = this.state.phase;
    const { state, actions } = step(this.state, event);
    this.state = state;
    // Saved before acting, so the record is complete when "ended" is announced.
    this.flushRecord();
    if (state.phase !== before) {
      this.deps.log.info("phase", { session: this.id, from: before, to: state.phase });
      this.deps.hooks?.phase?.(state.phase, this.desk.deal.phase);
    }
    for (const action of actions) this.run(action);
    this.publishLive();
    // A tap waits for the call to be free, then goes in like a turn of hers.
    if (this.state.phase === "listening" && this.taps.length > 0) this.dispatch({ type: "app_turn", leg: "seller", key: this.taps[0].key });
  }

  // ---- The seller's card (SPEC 14.6) -----------------------------------------------------

  /** The current card and who is talking. */
  live(): LiveView {
    const card = this.desk.card(this.deps.cardContext);
    const { phase, turn, expect } = this.state;
    return { card, talk: { phase, speaker: phase === "interpreting" || phase === "speaking" ? (turn?.speaker ?? null) : null, waitingFor: phase === "listening" ? expect : null }, events: [] };
  }

  private publishLive(): void {
    if (!this.deps.hooks?.live) return;
    const view = this.live();
    const json = JSON.stringify([view.card, view.talk]);
    if (json === this.lastLive?.json) return;
    view.events = cardEvents(this.lastLive?.card ?? null, view.card);
    this.lastLive = { card: view.card, json };
    this.deps.hooks.live(view);
  }

  /** The seller tapped Confirm at the read-back: counts exactly like her spoken yes. */
  confirmBySeller(version?: number): TapRefused | null {
    if (this.state.phase === "ended") return "CALL_ENDED";
    if (this.desk.deal.phase !== "awaiting_confirmation") return "NOT_READING_BACK";
    // A tap from an earlier read-back (the terms changed since) does not count for this one.
    if (version !== undefined && version !== this.desk.readBackVersion) return "STALE_VERSION";
    if (this.desk.deal.confirmations.seller || this.taps.some((t) => t.key.startsWith("confirm"))) return "ALREADY_CONFIRMED";
    const tappedOn = this.desk.readBackVersion;
    // Checked again when it runs: the read-back may have changed while Setu was speaking.
    this.tap("confirm", (turnId) =>
      this.desk.deal.phase === "awaiting_confirmation" && this.desk.readBackVersion === tappedOn && !this.desk.deal.confirmations.seller
        ? this.desk.handle("seller", "Confirmed on the app", "1", undefined, undefined, turnId)
        : null,
    );
    return null;
  }

  /** The seller picked which product an unmatched line is, on her card (13 Dec). */
  pickBySeller(lineId: string, choice: { product: string; sizeMm: number } | { keep: true }): TapRefused | null {
    if (this.state.phase === "ended") return "CALL_ENDED";
    if (!this.desk.deal.lines.some((line) => line.id === lineId && line.unmatched)) return "NOT_UNMATCHED";
    this.tap(`pick-${lineId}`, () => this.desk.pick(lineId, choice));
    return null;
  }

  /** The seller left a required term out from her card. */
  skipBySeller(term: TermName): TapRefused | null {
    if (this.state.phase === "ended") return "CALL_ENDED";
    if (!missingFields(this.desk.deal).some((m) => "term" in m && m.term === term) || !this.desk.deal.rules?.required.includes(term)) return "NOT_MISSING";
    this.tap(`skip-${term}`, (_turnId) => (this.desk.deal.phase === "negotiating" ? this.desk.skip(term) : null));
    return null;
  }

  private tap(kind: string, work: (turnId: number) => Promise<TurnResult> | TurnResult | null): void {
    this.taps.push({ key: `${kind}-${++this.tapNo}`, work });
    if (this.state.phase === "listening") this.dispatch({ type: "app_turn", leg: "seller", key: this.taps[0].key });
  }

  private async runTap(turnId: number, key: string): Promise<void> {
    const index = this.taps.findIndex((t) => t.key === key);
    const tap = index >= 0 ? this.taps.splice(index, 1)[0] : null;
    let result: TurnResult | null = null;
    try {
      result = tap ? await tap.work(turnId) : null;
    } catch (error) {
      this.deps.log.warn("tap failed", { session: this.id, key, error: String((error as Error).message ?? error) });
    }
    this.deps.log.info("seller tapped", { session: this.id, key, deal: this.desk.deal.phase });
    this.dispatch({ type: "interpreted", turnId, ...(result ?? { outputs: [], expect: null, finish: false }) });
  }

  private saved = 0;
  private flushRecord(): void {
    while (this.saved < this.desk.record.length) {
      const entry = this.desk.record[this.saved++];
      this.deps.hooks?.record?.(entry);
    }
  }

  private run(action: Action): void {
    const { phone, log } = this.deps;
    switch (action.type) {
      case "dial": {
        const person = this.person(action.leg);
        phone.dial(person.phone, action.leg, this.id).catch((error) => {
          log.warn("dial failed", { session: this.id, leg: action.leg, error: String((error as Error).message ?? error) });
          this.dispatch({ type: "leg", leg: action.leg, event: "failed" });
        });
        break;
      }
      case "chime":
        this.play(action.leg, async () => phone.sendAudio({ sessionId: this.id, leg: action.leg }, CHIME), null);
        break;
      case "say":
        this.play(action.leg, async () => {
          const audio = await this.deps.speech.phrase(this.text(action.phrase, action.leg), this.person(action.leg).language);
          this.send(action.leg, audio);
          return samplesToMs(audio.length / 2);
        }, action.mark);
        break;
      case "speak":
        // The last guard: nothing private is ever spoken on the buyer's call.
        if (action.private && action.leg !== "seller") {
          log.warn("blocked a private line for the buyer", { session: this.id });
          this.confirmMarkSoon(action.leg, action.mark);
          break;
        }
        this.play(action.leg, async () => {
          let first = true;
          let bytes = 0;
          await this.legs[action.leg].voice!.speak(action.text, (audio) => {
            if (first) {
              first = false;
              this.timer.mark("ttsFirstAudio");
            }
            this.send(action.leg, audio);
            this.timer.mark("firstAudioSent", { once: true });
            bytes += audio.length;
          });
          this.finishTiming();
          return samplesToMs(bytes / 2);
        }, action.mark);
        break;
      case "interpret":
        void this.interpret(action.turn.id, action.turn.speaker, action.turn.text, action.turn.digit);
        break;
      case "app_turn":
        void this.runTap(action.turn.id, action.key);
        break;
      case "set_language":
        log.info("buyer chose a language", { session: this.id, from: this.buyer.language, to: action.language });
        this.buyer.language = action.language;
        this.desk.setLanguage("buyer", action.language);
        this.legs.buyer.voice?.close();
        this.legs.buyer.voice = this.deps.speech.voice(action.language);
        this.reopenListener("buyer");
        this.prepare("buyer");
        break;
      case "hangup":
        void phone.hangup({ sessionId: this.id, leg: action.leg });
        this.closeLeg(action.leg);
        break;
      case "ended":
        this.endedAt = new Date();
        for (const { timer } of this.marks.values()) clearTimeout(timer);
        this.marks.clear();
        this.closeLeg("seller");
        this.closeLeg("buyer");
        log.info("deal call ended", { session: this.id, reason: action.reason, turns: this.desk.record.length, deal: this.desk.deal.phase });
        if (this.timings.length > 0) log.info("timing summary", { session: this.id, ...TurnTimer.summary(this.timings) });
        for (const cb of this.onEnd) cb(action.reason);
        break;
    }
  }

  private text(key: PhraseKey, leg: Leg): string {
    const language = this.person(leg).language;
    return phraseText(key, language, {
      seller: this.seller.name,
      buyer: this.buyer.name,
      other: this.person(other(leg)).name,
      options: optionsText(language, this.state.choices),
    });
  }

  private send(leg: Leg, audio: Buffer): void {
    this.deps.phone.sendAudio({ sessionId: this.id, leg }, bufferToPcm(audio));
  }

  /**
   * Queues audio on a leg, then its mark. If the audio fails, the mark is still settled so
   * the call never waits forever.
   */
  private play(leg: Leg, produce: () => Promise<number | void>, mark: string | null): void {
    const runtime = this.legs[leg];
    runtime.out = runtime.out.then(async () => {
      let ms = 0;
      try {
        ms = (await produce()) ?? 0;
      } catch (error) {
        this.deps.log.warn("playback failed", { session: this.id, leg, error: String((error as Error).message ?? error) });
      }
      if (mark === null) return;
      this.deps.phone.sendMark({ sessionId: this.id, leg }, mark);
      const timer = setTimeout(() => this.confirmMark(leg, mark), ms + (this.deps.markGraceMs ?? 3000));
      this.marks.set(mark, { leg, timer });
    });
  }

  private confirmMarkSoon(leg: Leg, name: string): void {
    this.marks.set(name, { leg, timer: setTimeout(() => this.confirmMark(leg, name), 0) });
  }

  private confirmMark(leg: Leg, name: string): void {
    const pending = this.marks.get(name);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.marks.delete(name);
    this.dispatch({ type: "played", leg, mark: name });
  }

  private async interpret(turnId: number, speaker: Leg, text: string, digit?: string): Promise<void> {
    if (!digit) {
      this.timer.start(this.legs[speaker].lastVoiceAt || Date.now());
      this.timer.mark("transcript");
    }
    this.deps.log.info("turn heard", { session: this.id, turn: turnId, speaker, text, digit });
    const budget = this.deps.interpretTimeoutMs ?? 6000;
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(new Error("TIMEOUT")), budget);
    // Fast path: a turn without figures is translated and spoken sentence by sentence while the
    // full check runs; that check then does not repeat the translation.
    const early = !digit && this.deps.fastTranslate && this.desk.canSpeakEarly(speaker, text) ? this.speakEarly(turnId, speaker, text, controller.signal) : undefined;
    const reassure = digit ? null : setTimeout(() => !this.earlyStarted.has(turnId) && this.dispatch({ type: "still_working", turnId }), this.deps.stillWorkingAfterMs ?? 2500);
    const stop = () => {
      this.earlyStarted.delete(turnId);
      clearTimeout(deadline);
      if (reassure) clearTimeout(reassure);
    };
    const timedOut = new Promise<never>((_, reject) => controller.signal.addEventListener("abort", () => reject(controller.signal.reason)));
    timedOut.catch(() => {});
    // One answer is waited for until the deadline. Only a real error (not slowness) is tried again.
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const result = await Promise.race([this.desk.handle(speaker, text, digit, controller.signal, early, turnId), timedOut]);
        const wentFast = this.earlyStarted.has(turnId);
        stop();
        this.timer.mark("translation", { once: true });
        const answered = this.deps.interpreter.lastAnswer?.() ?? null;
        this.deps.log.info("turn result", {
          session: this.id,
          turn: turnId,
          deal: this.desk.deal.phase,
          // Which model answered this turn, how fast, and whether the backup was asked too.
          ...(answered && !digit ? { model: answered.model, modelMs: answered.ms, raced: answered.raced } : {}),
          // Private lines are logged by kind only.
          outputs: result.outputs.map((o) => (o.private ? `${o.leg}: [private]` : `${o.leg}: ${"text" in o ? o.text : o.phrase}`)),
        });
        this.dispatch({ type: "interpreted", turnId, ...result });
        this.recordTrace(turnId, speaker, text, digit, result, wentFast ? "fast" : digit ? "keypad" : "full");
        if (!result.outputs.some((o) => "text" in o && o.leg === other(speaker))) this.timer.finish();
        return;
      } catch (error) {
        if (error instanceof StaleTurnError) {
          // Superseded or already answered: the call has moved on, so this result is dropped.
          stop();
          this.deps.log.info("turn result dropped", { session: this.id, turn: turnId });
          return;
        }
        this.deps.log.warn("interpretation failed", { session: this.id, turn: turnId, attempt, error: String((error as Error).message ?? error) });
        if (controller.signal.aborted) break;
      }
    }
    stop();
    this.timer.finish();
    this.dispatch({ type: "interpret_failed", turnId });
    this.recordTrace(turnId, speaker, text, digit, { outputs: [{ leg: speaker, phrase: "repeat" }], expect: speaker, finish: false }, "none", "No answer in time: the speaker was asked to repeat");
  }

  // ---- "Behind the call" (13 Dec) ---------------------------------------------------------

  private readonly traces = new Map<number, TurnTrace>();
  /** The turn whose first audio is still to be timed. */
  private timingTurn: number | null = null;

  /** Completes a turn's trace and sends it on, after the turn's own work. Never throws. */
  private recordTrace(turnId: number, speaker: Leg, text: string, digit: string | undefined, result: TurnResult, path: TurnTrace["interpreter"]["path"], failed?: string): void {
    try {
      const answered = path === "full" || path === "fast" ? (this.deps.interpreter.lastAnswer?.() ?? null) : null;
      const base = result.trace ?? {
        turnId, seq: null, speaker, language: this.person(speaker).language, heard: { text: text || digit || "" },
        proposed: null, accepted: [], checks: [], overrode: false, at: new Date().toISOString(),
        spoken: result.outputs.map((o): TraceSpoken => ("text" in o ? { leg: o.leg, text: o.text, source: "template" } : { leg: o.leg, text: this.text(o.phrase, o.leg), source: "phrase" })),
      };
      const peek = this.timer.peek();
      const trace: TurnTrace = {
        ...base,
        turnId,
        heard: { text: base.heard.text || text, sttMs: peek.transcript ?? null },
        interpreter: {
          path,
          models: answered?.models ?? (answered ? [answered.model] : []),
          winner: answered?.model ?? null,
          ms: answered?.ms ?? null,
          staleDropped: this.traces.get(turnId)?.interpreter.staleDropped ?? 0,
          ...(failed ? { failed } : {}),
        },
        timing: null,
      };
      this.traces.set(turnId, trace);
      if (this.traces.size > 200) this.traces.delete(this.traces.keys().next().value!);
      this.timingTurn = turnId;
      this.emitTrace(trace);
    } catch (error) {
      this.deps.log.warn("trace failed", { session: this.id, turn: turnId, error: String((error as Error).message ?? error) });
    }
  }

  private noteStale(turnId: number): void {
    const trace = this.traces.get(turnId);
    if (!trace) return;
    trace.interpreter.staleDropped += 1;
    this.emitTrace(trace);
  }

  /** Off the turn's path: the hook runs later, and a failure there is only logged. */
  private emitTrace(trace: TurnTrace): void {
    const hook = this.deps.hooks?.trace;
    if (!hook) return;
    const copy = structuredClone(trace);
    setImmediate(() => {
      try {
        hook(copy);
      } catch (error) {
        this.deps.log.warn("trace hook failed", { session: this.id, error: String((error as Error).message ?? error) });
      }
    });
  }

  /** Turns whose fast-path speech has begun (no "still translating" for them). */
  private readonly earlyStarted = new Set<number>();

  /**
   * Streams the translation and speaks each whole sentence that is safe before the check (no
   * figure, right script). One unsafe sentence stops it: the full check then speaks the turn.
   */
  private async speakEarly(turnId: number, speaker: Leg, text: string, signal: AbortSignal): Promise<EarlySpeech> {
    const listener = other(speaker);
    const to = this.person(listener).language;
    const spoken: string[] = [];
    let stopped = false;
    const splitter = new SentenceSplitter((sentence) => {
      if (stopped || signal.aborted) return;
      if (!safeToSpeakEarly(sentence, to)) {
        stopped = true;
        this.deps.log.info("fast path stopped", { session: this.id, turn: turnId, reason: "figure or script" });
        return;
      }
      spoken.push(sentence);
      this.earlyStarted.add(turnId);
      if (spoken.length === 1) this.timer.mark("translation");
      this.dispatch({ type: "early_speech", turnId, leg: listener, text: forSpeech(sentence) });
    });
    const stream = this.deps.fastTranslate!({ text, party: speaker, from: this.person(speaker).language, to }, (chunk) => splitter.push(chunk), signal)
      .then(() => {
        splitter.end();
        return true;
      })
      .catch((error: unknown) => {
        this.deps.log.warn("fast path failed", { session: this.id, turn: turnId, error: String((error as Error).message ?? error) });
        return false;
      });
    const finished = await Promise.race([stream, new Promise<false>((resolve) => setTimeout(() => resolve(false), this.deps.fastWaitMs ?? 5000).unref())]);
    if (!finished) stopped = true;
    return { text: spoken.join(" "), complete: finished && !stopped && spoken.length > 0 };
  }

  private finishTiming(): void {
    const timing = this.timer.finish();
    if (!timing) return;
    this.timings.push(timing);
    this.deps.log.info("turn timing", { session: this.id, turn: this.timings.length, ...timing });
    const trace = this.timingTurn !== null ? this.traces.get(this.timingTurn) : undefined;
    if (trace && !trace.timing) {
      trace.timing = { ttsFirstAudioMs: timing.ttsFirstAudio ?? null, totalMs: timing.firstAudioSent ?? null };
      if (trace.heard.sttMs === null) trace.heard.sttMs = timing.transcript ?? null;
      this.timingTurn = null;
      this.emitTrace(trace);
    }
  }

  private openLeg(leg: Leg): void {
    const runtime = this.legs[leg];
    if (runtime.listener || this.state.phase === "ended") return;
    const { language } = this.person(leg);
    this.listenOn(leg);
    runtime.voice = this.deps.speech.voice(language);
  }

  /**
   * Each side is heard in its own language. Not "auto": tested on 7 Dec 2026, auto wrote
   * Bengali in Latin letters ("Hyan, Banglay kotha bolun"), while bn-IN was exact.
   */
  private listenOn(leg: Leg): void {
    this.legs[leg].listener = this.deps.speech.listen(this.person(leg).language, {
      onFinal: (text) => this.heard(leg, text),
      onSpeechEnd: () => this.state.phase === "listening" && this.timer.mark("sttSpeechEnd"),
    });
  }

  private reopenListener(leg: Leg): void {
    if (!this.legs[leg].listener) return;
    this.legs[leg].listener!.close();
    this.listenOn(leg);
  }

  private closeLeg(leg: Leg): void {
    const runtime = this.legs[leg];
    runtime.listener?.close();
    runtime.voice?.close();
    runtime.listener = undefined;
    runtime.voice = undefined;
  }

  /** For the app. `turns` is the shared record; `sellerNotes` must only ever be shown to the seller. */
  summary() {
    return {
      id: this.id,
      phase: this.state.phase,
      endReason: this.state.endReason,
      seller: { name: this.seller.name, language: this.seller.language },
      buyer: { name: this.buyer.name, language: this.buyer.language, savedLanguage: this.savedBuyerLanguage, consent: this.state.consent },
      turns: this.desk.sharedRecord(),
      sellerNotes: this.desk.record.filter((entry) => entry.visibility === "seller_only"),
      deal: this.desk.finalTerms(),
      startedAt: this.startedAt.toISOString(),
      endedAt: this.endedAt?.toISOString() ?? null,
    };
  }
}
