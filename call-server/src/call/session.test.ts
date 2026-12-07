import { describe, expect, it } from "vitest";
import { base64ToPcm } from "../audio.js";
import { silentLog } from "../log.js";
import type { Leg, LegEvent, LegRef, TelephonyAdapter } from "../telephony.js";
import { CallSession, type Person } from "./session.js";
import type { Listener, Speech, Voice } from "./speech.js";
import type { Translator } from "./translator.js";

const SELLER: Person = { name: "Soumya", phone: "+919800000001", language: "hi-IN" };
const BUYER: Person = { name: "Abhinav", phone: "+919800000002", language: "bn-IN" };

/** A phone network that answers marks at once and records what each leg heard. */
class FakePhone implements TelephonyAdapter {
  session!: CallSession;
  dialled: Leg[] = [];
  hungUp: Leg[] = [];
  heard: Record<Leg, string[]> = { seller: [], buyer: [] };
  samples: Record<Leg, number> = { seller: 0, buyer: 0 };
  autoMark = true;
  async dial(_to: string, leg: Leg) {
    this.dialled.push(leg);
    return { callId: `CA-${leg}` };
  }
  onAudio() {}
  onDtmf() {}
  onLegEvent() {}
  onMark() {}
  sendAudio(ref: LegRef, pcm: Int16Array) {
    this.samples[ref.leg] += pcm.length;
  }
  sendMark(ref: LegRef, name: string) {
    this.heard[ref.leg].push(name);
    if (this.autoMark) queueMicrotask(() => this.session.mark(ref.leg, name));
  }
  clear() {}
  async hangup(ref: LegRef) {
    this.hungUp.push(ref.leg);
  }
}

/** Speech that "says" text by encoding it, so tests can read what each leg was sent. */
class FakeSpeech implements Speech {
  listeners: Record<string, { onFinal: (t: string) => void; sent: Buffer[] }> = {};
  spoken: Record<Leg, string[]> = { seller: [], buyer: [] };
  phrases: string[] = [];
  listen(language: string, events: { onFinal: (t: string) => void }): Listener {
    const entry = { onFinal: events.onFinal, sent: [] as Buffer[] };
    this.listeners[language] = entry;
    return { send: (b) => entry.sent.push(b), close: () => {} };
  }
  voice(language: string): Voice {
    return {
      speak: async (text, onAudio) => {
        this.spoken[language === "hi-IN" ? "seller" : "buyer"].push(text);
        onAudio(Buffer.alloc(640, 1));
      },
      close: () => {},
    };
  }
  async phrase(text: string) {
    this.phrases.push(text);
    return Buffer.alloc(320, 2);
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

function setup(translator: Translator = { translate: async ({ text, to }) => `[${to}] ${text}` }) {
  const phone = new FakePhone();
  const speech = new FakeSpeech();
  const session = new CallSession("s1", SELLER, BUYER, { phone, speech, translator, log: silentLog, translateTimeoutMs: 50, markGraceMs: 30 });
  phone.session = session;
  return { phone, speech, session };
}

async function connect({ session }: ReturnType<typeof setup>) {
  session.start();
  session.legEvent("seller", "connected");
  session.legEvent("buyer", "connected");
  await tick();
}

const say = (speech: FakeSpeech, language: string, text: string) => speech.listeners[language].onFinal(text);

describe("CallSession", () => {
  it("relays Hindi to the buyer in Bengali and Bengali to the seller in Hindi", async () => {
    const env = setup();
    await connect(env);
    const { session, speech, phone } = env;
    expect(phone.dialled).toEqual(["seller", "buyer"]);
    expect(session.state.phase).toBe("listening");

    say(speech, "hi-IN", "पचास बॉक्स चाहिए?");
    await tick();
    expect(speech.spoken.buyer).toEqual(["[bn-IN] पचास बॉक्स चाहिए?"]);
    expect(speech.spoken.seller).toEqual([]);
    expect(session.state.phase).toBe("listening");

    say(speech, "bn-IN", "হ্যাঁ, লাগবে।");
    await tick();
    expect(speech.spoken.seller).toEqual(["[hi-IN] হ্যাঁ, লাগবে।"]);
    expect(session.record.map((t) => [t.speaker, t.lang, t.translatedLang])).toEqual([["seller", "hi-IN", "bn-IN"], ["buyer", "bn-IN", "hi-IN"]]);
    // The speaker heard the filler each time; greetings were cached phrases.
    expect(phone.heard.seller.filter((m) => m.includes("filler"))).toHaveLength(1);
    expect(speech.phrases).toContain("एक पल, बात पहुँचा रहे हैं।");
    expect(session.timings).toHaveLength(2);
  });

  it("lets only the first speaker through and keeps the other's audio from the recogniser", async () => {
    const env = setup({ translate: () => new Promise((resolve) => setTimeout(() => resolve("ok"), 20)) });
    await connect(env);
    const { session, speech } = env;
    say(speech, "hi-IN", "पहला");
    say(speech, "bn-IN", "দ্বিতীয়");
    expect(session.state.turn?.speaker).toBe("seller");
    // While translating, the buyer's line feeds silence to the recogniser.
    session.audio("buyer", Int16Array.from([9000, -9000, 9000, -9000]));
    const sent = speech.listeners["bn-IN"].sent.at(-1)!;
    expect([...base64ToPcm(sent.toString("base64"))]).toEqual([0, 0, 0, 0]);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(speech.spoken.seller).toEqual([]);
    expect(session.state.phase).toBe("listening");
  });

  it("retries a slow translation once, then asks the speaker to repeat", async () => {
    let calls = 0;
    const env = setup({ translate: ({ signal }) => { calls++; return new Promise((_r, reject) => signal?.addEventListener("abort", () => reject(new Error("TIMEOUT")))); } });
    await connect(env);
    say(env.speech, "bn-IN", "...");
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(calls).toBe(2);
    expect(env.phone.heard.buyer.some((m) => m.includes("repeat"))).toBe(true);
    expect(env.speech.spoken.seller).toEqual([]);
    expect(env.session.state.phase).toBe("listening");
  });

  it("carries on if Exotel never confirms a mark", async () => {
    const env = setup();
    env.phone.autoMark = false;
    await connect(env);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(env.session.state.phase).toBe("listening");
  });

  it("tells the seller and hangs up when the buyer's line drops", async () => {
    const env = setup();
    await connect(env);
    let reason = "";
    env.session.whenEnded((r) => (reason = r));
    env.session.legEvent("buyer", "ended" as LegEvent);
    await tick();
    expect(env.phone.heard.seller.at(-1)).toContain("lineDropped");
    expect(env.phone.hungUp).toEqual(["seller"]);
    expect(reason).toBe("buyer_hung_up");
    expect(env.session.summary()).toMatchObject({ phase: "ended", endReason: "buyer_hung_up" });
  });

  it("treats a failed dial as the leg failing", async () => {
    const env = setup();
    env.phone.dial = async () => { throw new Error("DIAL_REJECTED"); };
    let reason = "";
    env.session.whenEnded((r) => (reason = r));
    env.session.start();
    await tick();
    expect(reason).toBe("seller_no_answer");
  });
});
