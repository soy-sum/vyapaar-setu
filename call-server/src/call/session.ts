// One deal call: two phone legs, their speech services, the shared record, and the
// coordinator. It carries out the coordinator's actions and feeds the results back in.

import type { LanguageCode } from "@/lib/languages";
import { bufferToPcm, pcmToBuffer, samplesToMs, silence, tone } from "../audio.js";
import { maskPhone } from "../config.js";
import { EndpointDetector } from "../endpoint.js";
import type { Log } from "../log.js";
import type { Leg, LegEvent, TelephonyAdapter } from "../telephony.js";
import { TurnTimer, type TurnTiming } from "../timing.js";
import { initialState, other, step, type Action, type CoordinatorEvent, type CoordinatorState, type EndReason } from "./coordinator.js";
import { PHRASES_FOR, phraseText, type PhraseKey } from "./phrases.js";
import type { Listener, Speech, Voice } from "./speech.js";
import type { Translator } from "./translator.js";

export interface Person {
  name: string;
  phone: string;
  language: LanguageCode;
}

/** One line of the shared record: both sides may see it. */
export interface SharedTurn {
  seq: number;
  speaker: Leg;
  lang: LanguageCode;
  original: string;
  translated: string;
  translatedLang: LanguageCode;
  at: string;
}

export interface SessionDeps {
  phone: TelephonyAdapter;
  speech: Speech;
  translator: Translator;
  log: Log;
  /** Per try; a slow translation is tried once more, then the speaker is asked to repeat. */
  translateTimeoutMs?: number;
  /** If Exotel never confirms a mark, we carry on this long after the audio should have ended. */
  markGraceMs?: number;
}

const CHIME = tone(160, 660, 0.15);

interface LegRuntime {
  listener?: Listener;
  voice?: Voice;
  detector: EndpointDetector;
  lastVoiceAt: number;
  /** Audio is played one piece after another on each leg. */
  out: Promise<void>;
}

export class CallSession {
  state: CoordinatorState = initialState();
  readonly record: SharedTurn[] = [];
  readonly timings: TurnTiming[] = [];
  readonly startedAt = new Date();
  endedAt: Date | null = null;
  private readonly legs: Record<Leg, LegRuntime> = {
    seller: { detector: new EndpointDetector(), lastVoiceAt: 0, out: Promise.resolve() },
    buyer: { detector: new EndpointDetector(), lastVoiceAt: 0, out: Promise.resolve() },
  };
  /** Marks sent and not yet confirmed, with their fallback timers. */
  private readonly marks = new Map<string, { leg: Leg; timer: NodeJS.Timeout }>();
  private readonly timer = new TurnTimer();
  private onEnd: ((reason: EndReason) => void)[] = [];

  constructor(readonly id: string, readonly seller: Person, readonly buyer: Person, private readonly deps: SessionDeps) {}

  person(leg: Leg): Person {
    return leg === "seller" ? this.seller : this.buyer;
  }

  whenEnded(cb: (reason: EndReason) => void): void {
    this.onEnd.push(cb);
  }

  /** Synthesises this call's fixed phrases while the phones ring. */
  prepare(): void {
    for (const leg of ["seller", "buyer"] as Leg[]) {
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
    // Half-duplex: only while listening does anyone's voice count. Otherwise the recogniser
    // hears silence, so neither the other side nor our own playback is transcribed.
    if (this.state.phase !== "listening") {
      runtime.listener.send(pcmToBuffer(silence(samplesToMs(pcm.length))));
      return;
    }
    runtime.listener.send(pcmToBuffer(pcm));
    const before = runtime.detector.lastVoiceMs;
    runtime.detector.push(pcm);
    if (runtime.detector.lastVoiceMs !== before) runtime.lastVoiceAt = Date.now();
  }

  mark(leg: Leg, name: string): void {
    this.confirmMark(leg, name);
  }

  // ---- The loop ------------------------------------------------------------------------

  dispatch(event: CoordinatorEvent): void {
    const before = this.state.phase;
    const { state, actions } = step(this.state, event);
    this.state = state;
    if (state.phase !== before) this.deps.log.info("phase", { session: this.id, from: before, to: state.phase });
    for (const action of actions) this.run(action);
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
      case "translate":
        void this.translate(action.turn.id, action.turn.speaker, action.turn.text);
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
        log.info("deal call ended", { session: this.id, reason: action.reason, turns: this.record.length });
        if (this.timings.length > 0) log.info("timing summary", { session: this.id, ...TurnTimer.summary(this.timings) });
        for (const cb of this.onEnd) cb(action.reason);
        break;
    }
  }

  private text(key: PhraseKey, leg: Leg): string {
    return phraseText(key, this.person(leg).language, { seller: this.seller.name, buyer: this.buyer.name, other: this.person(other(leg)).name });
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

  private confirmMark(leg: Leg, name: string): void {
    const pending = this.marks.get(name);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.marks.delete(name);
    this.dispatch({ type: "played", leg, mark: name });
  }

  private async translate(turnId: number, speaker: Leg, text: string): Promise<void> {
    const from = this.person(speaker).language;
    const to = this.person(other(speaker)).language;
    this.timer.start(this.legs[speaker].lastVoiceAt || Date.now());
    this.timer.mark("transcript");
    this.deps.log.info("turn heard", { session: this.id, turn: turnId, speaker, text });
    const timeout = this.deps.translateTimeoutMs ?? 5000;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const translated = await this.deps.translator.translate({ text, from, to, signal: AbortSignal.timeout(timeout) });
        this.timer.mark("translation");
        this.record.push({ seq: this.record.length + 1, speaker, lang: from, original: text, translated, translatedLang: to, at: new Date().toISOString() });
        this.deps.log.info("turn translated", { session: this.id, turn: turnId, translated });
        this.dispatch({ type: "translated", turnId, text: translated });
        return;
      } catch (error) {
        this.deps.log.warn("translation failed", { session: this.id, turn: turnId, attempt, error: String((error as Error).message ?? error) });
      }
    }
    this.timer.finish();
    this.dispatch({ type: "translate_failed", turnId });
  }

  private finishTiming(): void {
    const timing = this.timer.finish();
    if (!timing) return;
    this.timings.push(timing);
    this.deps.log.info("turn timing", { session: this.id, turn: this.timings.length, ...timing });
  }

  private openLeg(leg: Leg): void {
    const runtime = this.legs[leg];
    if (runtime.listener || this.state.phase === "ended") return;
    const { language } = this.person(leg);
    runtime.listener = this.deps.speech.listen(language, {
      onFinal: (text) => this.dispatch({ type: "transcript", leg, text }),
      onSpeechEnd: () => this.state.phase === "listening" && this.timer.mark("sttSpeechEnd"),
    });
    runtime.voice = this.deps.speech.voice(language);
  }

  private closeLeg(leg: Leg): void {
    const runtime = this.legs[leg];
    runtime.listener?.close();
    runtime.voice?.close();
    runtime.listener = undefined;
    runtime.voice = undefined;
  }

  /** For the app and for debugging: everything here is shared, nothing is seller-only yet. */
  summary() {
    return {
      id: this.id,
      phase: this.state.phase,
      endReason: this.state.endReason,
      seller: { name: this.seller.name, language: this.seller.language },
      buyer: { name: this.buyer.name, language: this.buyer.language },
      turns: this.record,
      startedAt: this.startedAt.toISOString(),
      endedAt: this.endedAt?.toISOString() ?? null,
    };
  }
}
