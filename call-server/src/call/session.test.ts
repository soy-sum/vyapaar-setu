import { describe, expect, it } from "vitest";
import type { Extraction, ExtractedItem } from "@/lib/deal/types";
import type { ExtractInput } from "@/lib/providers/types";
import { base64ToPcm } from "../audio.js";
import { silentLog } from "../log.js";
import type { Leg, LegRef, TelephonyAdapter } from "../telephony.js";
import { outputsFor, yesNo, type Interpreter } from "./deal-desk.js";
import { CallSession, type LiveView, type Person } from "./session.js";
import type { TurnTrace } from "@/lib/finale/trace";
import type { Listener, Speech, Voice } from "./speech.js";

const SELLER: Person = { name: "Soumya", phone: "+919800000001", language: "hi-IN" };
const BUYER: Person = { name: "Abhinav", phone: "+919800000002", language: "bn-IN" };

/** A phone network that answers marks at once and records what each leg was sent. */
class FakePhone implements TelephonyAdapter {
  session!: CallSession;
  dialled: Leg[] = [];
  hungUp: Leg[] = [];
  marks: Record<Leg, string[]> = { seller: [], buyer: [] };
  autoMark = true;
  async dial(_to: string, leg: Leg) {
    this.dialled.push(leg);
    return { callId: `CA-${leg}` };
  }
  onAudio() {}
  onDtmf() {}
  onLegEvent() {}
  onMark() {}
  sendAudio() {}
  sendMark(ref: LegRef, name: string) {
    this.marks[ref.leg].push(name);
    if (this.autoMark) queueMicrotask(() => this.session.mark(ref.leg, name));
  }
  clear() {}
  async hangup(ref: LegRef) {
    this.hungUp.push(ref.leg);
  }
}

/** Records every word each leg is sent: live text and fixed phrases alike. */
class FakeSpeech implements Speech {
  listeners: Record<string, { onFinal: (t: string) => void; sent: Buffer[] }> = {};
  heard: Record<Leg, string[]> = { seller: [], buyer: [] };
  private phraseLeg = new Map<string, Leg>();
  listen(language: string, events: { onFinal: (t: string) => void }): Listener {
    const entry = { onFinal: events.onFinal, sent: [] as Buffer[] };
    this.listeners[language] = entry;
    return { send: (b) => entry.sent.push(b), close: () => {} };
  }
  voice(language: string): Voice {
    const leg: Leg = language === SELLER.language ? "seller" : "buyer";
    return {
      speak: async (text, onAudio) => {
        this.heard[leg].push(text);
        onAudio(Buffer.alloc(640, 1));
      },
      close: () => {},
    };
  }
  async phrase(text: string, language: string) {
    this.heard[language === SELLER.language ? "seller" : "buyer"].push(text);
    return Buffer.alloc(320, 2);
  }
}

const item = (over: Partial<ExtractedItem>): ExtractedItem => ({
  product_code: null, size_mm: null, quantity: null, quantity_unit: null, price: null, price_unit: null, raw_number_text: "", ...over,
});
function extraction(over: Partial<Extraction>): Extraction {
  return {
    transcript_clean: "", translation: "", translation_english: "", intent: "offer", items: [],
    terms: { credit_days: null, freight_paid_by: null, delivery_days: null, gst: null, payment_terms: null, delivery_place: null },
    llm_confidence: 0.95, notes: "", numbers: "checked", ...over,
  };
}

/** Stands in for the LLM: each line of the script has a fixed understanding. */
class ScriptedInterpreter implements Interpreter {
  calls: ExtractInput[] = [];
  constructor(private readonly script: Record<string, Partial<Extraction>>) {}
  async extract(input: ExtractInput) {
    this.calls.push(input);
    const known = this.script[input.text];
    if (!known) throw new Error(`not in script: ${input.text}`);
    return extraction({ transcript_clean: input.text, translation: `[${input.to}] ${input.text}`, ...known });
  }
}

// The finale's demo deal: E6013 2.5 mm, 50 boxes at ₹1,480 per box. The catalogue floor is ₹1,420.
const DEAL: Record<string, Partial<Extraction>> = {
  "৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।": { intent: "request", items: [item({ product_code: "E6013", size_mm: 2.5, quantity: 50, quantity_unit: "box" })] },
  "रेट चौदह सौ अस्सी।": { intent: "offer", items: [item({ price: 1480 })] },
  "प्रति बॉक्स।": { intent: "clarification_answer", items: [item({ price_unit: "per_box" })] },
  "চোদ্দশো টাকা বাক্স, তিরিশ দিনের ক্রেডিট।": { intent: "counter_offer", items: [item({ price: 1400, price_unit: "per_box" })], terms: { credit_days: 30, freight_paid_by: null, delivery_days: null, gst: null, payment_terms: null, delivery_place: null } },
  "चौदह सौ अस्सी फाइनल। भाड़ा आपका, डिलीवरी सात दिन में।": { intent: "counter_offer", items: [item({ price: 1480, price_unit: "per_box" })], terms: { credit_days: null, freight_paid_by: "buyer", delivery_days: 7, gst: null, payment_terms: null, delivery_place: null } },
  "ঠিক আছে, ডিল ফাইনাল করুন।": { intent: "close" },
};

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

function setup(script: Record<string, Partial<Extraction>> = DEAL, interpreter?: Interpreter) {
  const phone = new FakePhone();
  const speech = new FakeSpeech();
  const session = new CallSession("s1", SELLER, BUYER, {
    phone, speech, interpreter: interpreter ?? new ScriptedInterpreter(script), log: silentLog, interpretTimeoutMs: 50, markGraceMs: 30,
  });
  phone.session = session;
  return { phone, speech, session };
}

/** Both answer; the buyer keeps Bengali and consents, by keypad. */
async function connect(env: ReturnType<typeof setup>) {
  await answerBoth(env);
  env.session.dtmf("buyer", "1");
  await tick();
  env.session.dtmf("buyer", "1");
  await tick();
  env.speech.heard.seller = [];
  env.speech.heard.buyer = [];
}

async function answerBoth(env: ReturnType<typeof setup>) {
  env.session.start();
  env.session.legEvent("seller", "connected");
  env.session.legEvent("buyer", "connected");
  await tick();
}

/** The buyer speaks in the opening, heard in his current language. */
async function buyerAnswers(env: ReturnType<typeof setup>, text: string, language = BUYER.language) {
  env.speech.listeners[language].onFinal(text);
  await tick(15);
}

/** Says a line on a leg and waits until the call is listening again. */
async function say(env: ReturnType<typeof setup>, leg: Leg, text: string) {
  const before = { seller: env.speech.heard.seller.length, buyer: env.speech.heard.buyer.length };
  env.speech.listeners[leg === "seller" ? SELLER.language : BUYER.language].onFinal(text);
  await tick(15);
  return { seller: env.speech.heard.seller.slice(before.seller), buyer: env.speech.heard.buyer.slice(before.buyer) };
}

const FLOOR_SIGNS = [/1,?420/, /১,?৪২০/, /न्यूनतम/, /न्यूनतम कीमत/, /floor/i];

describe("a full deal on the phone", () => {
  it("is negotiated, read back, confirmed by both, and ends; the buyer never hears the floor", async () => {
    const env = setup();
    await connect(env);
    let ended = "";
    env.session.whenEnded((r) => (ended = r));

    let heard = await say(env, "buyer", "৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
    expect(heard.seller.at(-1)).toBe("[hi-IN] ৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");

    // No unit: the seller is asked, and the buyer hears nothing yet.
    heard = await say(env, "seller", "रेट चौदह सौ अस्सी।");
    expect(heard.buyer.filter((t) => !t.includes("মুহূর্ত"))).toEqual([]);
    expect(heard.seller.at(-1)).toMatch(/प्रति बॉक्स या प्रति किलो/);
    // Only the seller may answer that.
    env.speech.listeners[BUYER.language].onFinal("হ্যালো?");
    await tick(15);
    expect(env.session.state.turn).toBeNull();

    heard = await say(env, "seller", "प्रति बॉक्स।");
    expect(heard.buyer.join(" ")).toMatch(/1,480|১,৪৮০|1480/);

    // A counter below the floor: the seller hears it, then a private note; the buyer hears nothing of it.
    heard = await say(env, "buyer", "চোদ্দশো টাকা বাক্স, তিরিশ দিনের ক্রেডিট।");
    expect(heard.seller.at(-1)).toMatch(/न्यूनतम कीमत/);
    expect(heard.seller.at(-1)).toMatch(/1,420/);

    await say(env, "seller", "चौदह सौ अस्सी फाइनल। भाड़ा आपका, डिलीवरी सात दिन में।");

    // The buyer closes: both hear the final terms from templates, in their own language.
    heard = await say(env, "buyer", "ঠিক আছে, ডিল ফাইনাল করুন।");
    const readBackSeller = heard.seller.at(-1)!;
    const readBackBuyer = heard.buyer.at(-1)!;
    expect(readBackSeller).toMatch(/फाइनल शर्तें/);
    expect(readBackSeller).toMatch(/74,000/); // 50 × 1,480
    expect(readBackBuyer).toMatch(/পাকা|নিশ্চিত|শর্ত/);
    expect(env.session.desk.deal.phase).toBe("awaiting_confirmation");

    // Yes by voice from the seller, and by keypad from the buyer.
    await say(env, "seller", "हाँ, पक्का।");
    env.session.dtmf("buyer", "1");
    await tick(30);
    expect(env.session.desk.deal.phase).toBe("confirmed");
    expect(ended).toBe("confirmed");
    expect(env.phone.hungUp.sort()).toEqual(["buyer", "seller"]);
    expect(env.speech.heard.buyer.at(-1)).toMatch(/WhatsApp/);
    if (process.env.SHOW_DEAL) console.log(JSON.stringify(env.speech.heard, null, 1));

    // Seller-only never reaches the buyer: not on the call, not in the shared record.
    for (const text of env.speech.heard.buyer) for (const sign of FLOOR_SIGNS) expect(text).not.toMatch(sign);
    const summary = env.session.summary();
    for (const turn of summary.turns) expect(JSON.stringify(turn)).not.toMatch(/1,?420|न्यूनतम/);
    expect(summary.sellerNotes).toHaveLength(1);
    expect(summary.sellerNotes[0]).toMatchObject({ speaker: "agent1", visibility: "seller_only" });
    expect(summary.deal).toMatchObject({ phase: "confirmed", lines: [{ product: "E6013", sizeMm: 2.5, quantity: { amount: 50, unit: "box" }, price: { amount: 1480, unit: "per_box" } }] });
    expect(JSON.stringify(summary.deal)).not.toMatch(/1420/);
  });

  it("never sends the interpreter a floor price", async () => {
    const interpreter = new ScriptedInterpreter(DEAL);
    const env = setup(DEAL, interpreter);
    await connect(env);
    await say(env, "buyer", "৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
    await say(env, "buyer", "চোদ্দশো টাকা বাক্স, তিরিশ দিনের ক্রেডিট।");
    await say(env, "seller", "रेट चौदह सौ अस्सी।");
    for (const call of interpreter.calls) expect(call.context).not.toMatch(/1420|1,420|floor/i);
  });

  it("checks figures with the speaker when the interpreter is unsure; the listener hears nothing until yes", async () => {
    const script = { "पचास बॉक्स, चौदह सौ अस्सी प्रति बॉक्स।": { items: [item({ product_code: "E6013", size_mm: 2.5, quantity: 50, quantity_unit: "box", price: 1480, price_unit: "per_box" })], llm_confidence: 0.6 } };
    const env = setup(script);
    await connect(env);
    let heard = await say(env, "seller", "पचास बॉक्स, चौदह सौ अस्सी प्रति बॉक्स।");
    expect(heard.seller.at(-1)).toMatch(/50 बॉक्स.*1,480.*सही है\?/);
    expect(heard.buyer).toEqual([]);
    expect(env.session.desk.deal.lines).toEqual([]);

    heard = await say(env, "seller", "हाँ");
    expect(heard.buyer.at(-1)).toContain("चौदह सौ अस्सी");
    expect(env.session.desk.deal.lines[0].price.value).toEqual({ amount: 1480, unit: "per_box" });
  });

  it("a no to the figure check asks the speaker again and records nothing", async () => {
    const script = { "पचास बॉक्स": { items: [item({ quantity: 50, quantity_unit: "box" })], llm_confidence: 0.5 } };
    const env = setup(script);
    await connect(env);
    await say(env, "seller", "पचास बॉक्स");
    env.session.dtmf("seller", "2");
    await tick(20);
    expect(env.speech.heard.seller.at(-1)).toMatch(/फिर बोलिए/);
    expect(env.speech.heard.buyer).toEqual([]);
    expect(env.session.desk.deal.lines).toEqual([]);
  });

  it("a slow answer is waited for: the speaker hears 'still translating', then the listener hears it", async () => {
    const interpreter = new ScriptedInterpreter(DEAL);
    const slow: Interpreter = { extract: (input) => new Promise((resolve) => setTimeout(() => resolve(interpreter.extract(input)), 60)) };
    const env = setup(DEAL, slow);
    (env.session as unknown as { deps: { interpretTimeoutMs: number; stillWorkingAfterMs: number } }).deps.interpretTimeoutMs = 200;
    (env.session as unknown as { deps: { stillWorkingAfterMs: number } }).deps.stillWorkingAfterMs = 20;
    await connect(env);
    env.speech.listeners[BUYER.language].onFinal("৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
    await tick(120);
    expect(env.speech.heard.buyer).toContain("অনুবাদ হচ্ছে, আর এক মুহূর্ত।");
    expect(env.speech.heard.seller.at(-1)).toBe("[hi-IN] ৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
    expect(env.session.state.phase).toBe("listening");
  });

  it("an answer that never comes is not asked for twice: at the deadline the speaker is asked to repeat", async () => {
    let calls = 0;
    const env = setup(DEAL, { extract: () => { calls++; return new Promise(() => {}); } });
    await connect(env);
    await say(env, "buyer", "...");
    await tick(150);
    expect(calls).toBe(1);
    expect(env.speech.heard.buyer.at(-1)).toMatch(/আরেকবার বলুন/);
    expect(env.speech.heard.seller.filter((t) => !t.includes("एक पल"))).toEqual([]);
    expect(env.session.state.phase).toBe("listening");
  });

  it("a real error (not slowness) is tried once more", async () => {
    const interpreter = new ScriptedInterpreter(DEAL);
    let calls = 0;
    const env = setup(DEAL, { extract: (input) => (++calls === 1 ? Promise.reject(new Error("UNAVAILABLE")) : interpreter.extract(input)) });
    await connect(env);
    await say(env, "buyer", "৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
    expect(calls).toBe(2);
    expect(env.speech.heard.seller.at(-1)).toBe("[hi-IN] ৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
  });

  it("while a turn is being handled, the other line is still heard (to keep its words), but never while Setu speaks to it", async () => {
    const env = setup(DEAL, { extract: () => new Promise(() => {}) });
    await connect(env);
    env.speech.listeners[SELLER.language].onFinal("पहला");
    env.session.audio("buyer", Int16Array.from([9000, -9000, 9000, -9000]));
    expect([...base64ToPcm(env.speech.listeners[BUYER.language].sent.at(-1)!.toString("base64"))]).toEqual([9000, -9000, 9000, -9000]);
    // The seller hears the filler now: her line feeds silence until it has played.
    env.session.audio("seller", Int16Array.from([9000, -9000, 9000, -9000]));
    expect([...base64ToPcm(env.speech.listeners[SELLER.language].sent.at(-1)!.toString("base64"))]).toEqual([0, 0, 0, 0]);
  });
});

describe("seller-only guards", () => {
  it("outputsFor drops a private line addressed to the buyer", () => {
    const deal = setup().session.desk.deal;
    const outputs = outputsFor(deal, [{ type: "not_in_catalogue", to: "buyer" as "seller", silent: true, lineId: "x" }], { seller: "hi-IN", buyer: "bn-IN" });
    expect(outputs).toEqual([]);
  });

  it("the session refuses to speak a private line on the buyer's call", async () => {
    const env = setup();
    await connect(env);
    env.session.dispatch({ type: "transcript", leg: "seller", text: "x" });
    env.session.dispatch({ type: "interpreted", turnId: env.session.state.turn!.id, outputs: [{ leg: "buyer", text: "SECRET floor ₹1,420", private: true }] });
    await tick(20);
    expect(env.speech.heard.buyer.join(" ")).not.toContain("SECRET");
    expect(env.session.state.phase).toBe("listening");
  });
});

describe("other endings", () => {
  it("tells the seller and hangs up when the buyer's line drops", async () => {
    const env = setup();
    await connect(env);
    let reason = "";
    env.session.whenEnded((r) => (reason = r));
    env.session.legEvent("buyer", "ended");
    await tick();
    expect(env.speech.heard.seller.at(-1)).toMatch(/लाइन कट गई/);
    expect(env.phone.hungUp).toEqual(["seller"]);
    expect(reason).toBe("buyer_hung_up");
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

describe("M4: opening and failures", () => {
  it("buyer says no to consent: polite goodbye to him, the seller is told, nothing is relayed", async () => {
    const env = setup();
    await answerBoth(env);
    expect(env.speech.heard.buyer.join(" ")).toMatch(/AI অনুবাদক.*বাংলায় কথা বলব.*বাংলা-র জন্য 1, হিন্দি-র জন্য 2, ইংরেজি-র জন্য 3 টিপুন/);
    expect(env.speech.heard.seller.at(-1)).toMatch(/सहमति ले रहे हैं/);
    let reason = "";
    env.session.whenEnded((r) => (reason = r));
    await buyerAnswers(env, "হ্যাঁ");
    expect(env.speech.heard.buyer.at(-1)).toMatch(/আপনি কি রাজি/);
    await buyerAnswers(env, "না");
    await tick(20);
    expect(env.speech.heard.buyer.at(-1)).toMatch(/সময় দেওয়ার জন্য ধন্যবাদ/);
    expect(env.speech.heard.seller.at(-1)).toMatch(/मना कर दिया/);
    expect(reason).toBe("buyer_declined");
    expect(env.phone.hungUp.sort()).toEqual(["buyer", "seller"]);
    expect(env.session.summary().buyer).toMatchObject({ consent: false });
    expect(env.session.desk.record).toEqual([]);
  });

  it("the buyer can choose another language; from then on he hears that language and is heard in it", async () => {
    const env = setup({ "fifty boxes please": { intent: "request", items: [item({ quantity: 50, quantity_unit: "box" })] } });
    await answerBoth(env);
    // Heard by the Bengali recogniser, as it would write it.
    await buyerAnswers(env, "ইংলিশে বলুন");
    expect(env.speech.heard.buyer.at(-1)).toMatch(/Do you agree?/);
    await buyerAnswers(env, "yes", "en-IN");
    expect(env.speech.heard.buyer.at(-1)).toMatch(/Thank you. Soumya is on the line/);
    // The recogniser now listens in English.
    env.speech.listeners["en-IN"].onFinal("fifty boxes please");
    await tick(15);
    expect(env.speech.heard.seller.at(-1)).toBe("[hi-IN] fifty boxes please");
    expect(env.session.summary().buyer).toMatchObject({ language: "en-IN", savedLanguage: "bn-IN", consent: true });
  });

  it("the buyer doesn't answer: the seller is told and the call ends", async () => {
    const env = setup();
    let reason = "";
    env.session.whenEnded((r) => (reason = r));
    env.session.start();
    env.session.legEvent("seller", "connected");
    await tick();
    env.session.legEvent("buyer", "no_answer");
    await tick();
    expect(env.speech.heard.seller.at(-1)).toMatch(/कॉल नहीं उठाया/);
    expect(reason).toBe("buyer_no_answer");
    expect(env.phone.hungUp).toEqual(["seller"]);
  });

  it("the seller hangs up mid-call: the buyer is told, and the record so far is kept", async () => {
    const env = setup();
    await connect(env);
    await say(env, "buyer", "৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
    env.session.legEvent("seller", "ended");
    await tick(15);
    expect(env.speech.heard.buyer.at(-1)).toMatch(/লাইন কেটে গেছে/);
    expect(env.session.summary()).toMatchObject({ phase: "ended", endReason: "seller_hung_up" });
    expect(env.session.summary().turns).toHaveLength(1);
  });

  it("a garbled number: unclear speech is asked again, the keypad is offered, and 1 confirms", async () => {
    const script = { "पचास बॉक्स, चौदह सौ अस्सी": { items: [item({ product_code: "E6013", size_mm: 2.5, quantity: 50, quantity_unit: "box", price: 1480, price_unit: "per_box" })], llm_confidence: 0.6 } };
    const env = setup(script);
    await connect(env);
    await say(env, "seller", "पचास बॉक्स, चौदह सौ अस्सी");
    expect(env.speech.heard.seller.at(-1)).toMatch(/सही है?/);

    // Loud audio, then an empty transcript: someone spoke but nothing was made out.
    const mumble = () => {
      env.session.audio("seller", new Int16Array(8000).fill(4000));
      env.speech.listeners["hi-IN"].onFinal("");
    };
    mumble();
    await tick(15);
    expect(env.speech.heard.seller.at(-1)).toBe("माफ़ कीजिए, एक बार फिर बोलिए?");
    mumble();
    await tick(15);
    expect(env.speech.heard.seller.slice(-2)).toEqual(["माफ़ कीजिए, एक बार फिर बोलिए?", "हाँ के लिए 1, ना के लिए 2 दबाइए।"]);
    expect(env.speech.heard.buyer).toEqual([]);

    env.session.dtmf("seller", "1");
    await tick(15);
    expect(env.session.desk.deal.lines[0].price.value).toEqual({ amount: 1480, unit: "per_box" });
    expect(env.speech.heard.buyer.at(-1)).toContain("चौदह सौ अस्सी");
  });

  it("an empty transcript with no real speech (line noise) is ignored", async () => {
    const env = setup();
    await connect(env);
    env.session.audio("seller", new Int16Array(800).fill(50));
    env.speech.listeners["hi-IN"].onFinal("");
    await tick(15);
    expect(env.speech.heard.seller).toEqual([]);
    expect(env.session.state.phase).toBe("listening");
  });
});

describe("yes and no", () => {
  it("are recognised only in short answers made of such words", () => {
    expect(yesNo("हाँ, पक्का।")).toBe("yes");
    expect(yesNo("হ্যাঁ")).toBe("yes");
    expect(yesNo("ঠিক আছে")).toBe("yes");
    expect(yesNo("Yes")).toBe("yes");
    expect(yesNo("ਹਾਂ ਜੀ")).toBe("yes");
    expect(yesNo("ಹೌದು")).toBe("yes");
    expect(yesNo("नहीं")).toBe("no");
    expect(yesNo("না")).toBe("no");
    expect(yesNo("हाँ, 45 दिन क्रेडिट")).toBeNull();
    expect(yesNo("नहीं, क्रेडिट चाहिए")).toBeNull();
    expect(yesNo("")).toBeNull();
  });
});

describe("phone rules on a call (M6.2)", () => {
  it("asks the seller about GST before the read-back, in plain words", async () => {
    const { phoneRules } = await import("@/lib/deal/state");
    const script = {
      "पचास बॉक्स 6013 ढाई, चौदह सौ अस्सी प्रति बॉक्स, एडवांस पेमेंट, सात दिन में डिलीवरी।": {
        items: [item({ product_code: "E6013", size_mm: 2.5, quantity: 50, quantity_unit: "box", price: 1480, price_unit: "per_box" })],
        terms: { credit_days: null, freight_paid_by: null, delivery_days: 7, gst: null, payment_terms: "advance" as const, delivery_place: null },
      },
      "ঠিক আছে, ডিল ফাইনাল।": { intent: "close" as const },
      "GST अलग।": { intent: "clarification_answer" as const, terms: { credit_days: null, freight_paid_by: null, delivery_days: null, gst: "extra" as const, payment_terms: null, delivery_place: null } },
    };
    const phone = new FakePhone();
    const speech = new FakeSpeech();
    const session = new CallSession("s1", SELLER, BUYER, {
      phone, speech, interpreter: new ScriptedInterpreter(script), log: silentLog, interpretTimeoutMs: 50, markGraceMs: 30,
      dealSetup: { rules: phoneRules({ freightPaidBy: "buyer", deliveryPlace: "Kolkata" }) },
    });
    phone.session = session;
    const env = { phone, speech, session };
    await connect(env);
    await say(env, "seller", "पचास बॉक्स 6013 ढाई, चौदह सौ अस्सी प्रति बॉक्स, एडवांस पेमेंट, सात दिन में डिलीवरी।");
    const asked = await say(env, "buyer", "ঠিক আছে, ডিল ফাইনাল।");
    expect(asked.seller.at(-1)).toBe("GST अलग या शामिल?");
    const readBack = await say(env, "seller", "GST अलग।");
    expect(readBack.seller.at(-1)).toMatch(/पेमेंट एडवांस.*डिलीवरी 7 दिन में, Kolkata/);
    expect(readBack.buyer.at(-1)).toMatch(/পেমেন্ট অ্যাডভান্স/);
    expect(session.desk.finalTerms()).toMatchObject({ creditDays: 0, terms: { paymentTerms: "advance", deliveryPlace: "Kolkata", freightPaidBy: "buyer" } });
  });
});

describe("the seller's card on a call (M6.3)", () => {
  const SCRIPT = {
    "पचास बॉक्स 6013 ढाई, चौदह सौ अस्सी प्रति बॉक्स, एडवांस पेमेंट, सात दिन में डिलीवरी।": {
      items: [item({ product_code: "E6013", size_mm: 2.5, quantity: 50, quantity_unit: "box", price: 1480, price_unit: "per_box" })],
      terms: { credit_days: null, freight_paid_by: null, delivery_days: 7, gst: null, payment_terms: "advance" as const, delivery_place: null },
    },
    "ঠিক আছে, ডিল ফাইনাল।": { intent: "close" as const },
    "GST अलग।": { intent: "clarification_answer" as const, terms: { credit_days: null, freight_paid_by: null, delivery_days: null, gst: "extra" as const, payment_terms: null, delivery_place: null } },
  };

  async function call() {
    const { phoneRules } = await import("@/lib/deal/state");
    const views: LiveView[] = [];
    const phone = new FakePhone();
    const speech = new FakeSpeech();
    const session = new CallSession("s1", SELLER, BUYER, {
      phone, speech, interpreter: new ScriptedInterpreter(SCRIPT), log: silentLog, interpretTimeoutMs: 50, markGraceMs: 30,
      dealSetup: { rules: phoneRules({ freightPaidBy: "buyer", deliveryPlace: "Kolkata" }) },
      cardContext: { gstType: "igst", validityDays: 7 },
      hooks: { live: (view) => views.push(view) },
    });
    phone.session = session;
    const env = { phone, speech, session };
    await connect(env);
    let ended = "";
    session.whenEnded((r) => (ended = r));
    await say(env, "seller", "पचास बॉक्स 6013 ढाई, चौदह सौ अस्सी प्रति बॉक्स, एडवांस पेमेंट, सात दिन में डिलीवरी।");
    await say(env, "buyer", "ঠিক আছে, ডিল ফাইনাল।");
    return { env, session, views, ended: () => ended };
  }

  it("fills live: items, still to agree, then the read-back; the seller's tap counts as her yes", async () => {
    const { env, session, views, ended } = await call();
    expect(session.live().card.stillToAgree.map((m) => m.key)).toEqual(["gst"]);
    expect(session.confirmBySeller()).toBe("NOT_READING_BACK");
    await say(env, "seller", "GST अलग।");
    expect(session.live().card).toMatchObject({ status: "reading_back", readBack: { seller: null, buyer: null }, totals: { gstType: "igst", gstRate: 18 } });

    expect(session.confirmBySeller()).toBeNull();
    expect(session.confirmBySeller()).toBe("ALREADY_CONFIRMED");
    await tick(15);
    expect(session.live().card.readBack).toEqual({ seller: true, buyer: null });
    expect(session.desk.record.at(-1)).toMatchObject({ speaker: "seller", original: "Confirmed on the app" });

    await say(env, "buyer", "হ্যাঁ");
    await tick(60);
    expect(ended()).toBe("confirmed");
    const events = views.flatMap((v) => v.events);
    expect(events).toEqual(expect.arrayContaining([
      { kind: "read_back_started" },
      { kind: "answer", party: "seller", yes: true },
      { kind: "answer", party: "buyer", yes: true },
      { kind: "status_changed", status: "agreed_on_call" },
    ]));
    // Who is talking, for the app's line.
    expect(views.some((v) => v.talk.phase === "interpreting" && v.talk.speaker === "buyer")).toBe(true);
  });

  it("a tap while Setu is busy waits for the call to be free", async () => {
    const { env, session } = await call();
    env.speech.listeners[SELLER.language].onFinal("GST अलग।");
    expect(session.state.phase).not.toBe("listening");
    // Not reading back yet: refused, nothing queued.
    expect(session.confirmBySeller()).toBe("NOT_READING_BACK");
    await tick(15);
    expect(session.live().card.status).toBe("reading_back");
    env.speech.listeners[BUYER.language].onFinal("হ্যাঁ");
    expect(session.state.phase).toBe("interpreting");
    expect(session.confirmBySeller()).toBeNull();
    await tick(60);
    expect(session.desk.deal.phase).toBe("confirmed");
  });

  it("Skip leaves a required term out and starts the read-back; anything else is refused", async () => {
    const { env, session } = await call();
    expect(session.skipBySeller("deliveryDays")).toBe("NOT_MISSING");
    const before = env.speech.heard.buyer.length;
    expect(session.skipBySeller("gst")).toBeNull();
    await tick(15);
    expect(session.live().card.status).toBe("reading_back");
    expect(session.desk.deal.skipped).toEqual(["gst"]);
    expect(env.speech.heard.buyer.slice(before).join(" ")).toMatch(/পেমেন্ট অ্যাডভান্স/);
  });
});

describe("fast path for turns without figures (12 Dec)", () => {
  /** An interpreter that answers after `ms`. */
  class SlowInterpreter extends ScriptedInterpreter {
    constructor(script: Record<string, Partial<Extraction>>, private readonly ms: number) { super(script); }
    async extract(input: ExtractInput) {
      await tick(this.ms);
      return super.extract(input);
    }
  }

  function fastSetup(fast: (text: string) => string[], script: Record<string, Partial<Extraction>>, ms = 40) {
    const calls: string[] = [];
    const phone = new FakePhone();
    const speech = new FakeSpeech();
    const session = new CallSession("s1", SELLER, BUYER, {
      phone, speech, interpreter: new SlowInterpreter(script, ms), log: silentLog, interpretTimeoutMs: 400, markGraceMs: 30, stillWorkingAfterMs: 20,
      fastTranslate: async (input, onText) => {
        calls.push(input.text);
        for (const chunk of fast(input.text)) {
          await tick(1);
          onText(chunk);
        }
      },
    });
    phone.session = session;
    return { env: { phone, speech, session }, calls };
  }

  const GREETING = "नमस्ते, कैसे हैं आप? अब माल की बात करते हैं।";
  const GREETING_BN = ["নমস্কার, কেমন আছেন? ", "এবার মালের ", "কথা বলি।"];

  it("speaks the streamed translation sentence by sentence, before the full check, and does not repeat it", async () => {
    const { env, calls } = fastSetup(() => GREETING_BN, { "नमस्ते, कैसे हैं आप?": { intent: "greeting" } });
    await connect(env);
    env.speech.listeners[SELLER.language].onFinal("नमस्ते, कैसे हैं आप?");
    await tick(20);
    // The full check (40 ms) has not answered yet, but the buyer already hears the first sentence.
    expect(env.speech.heard.buyer[0]).toBe("নমস্কার, কেমন আছেন?");
    await tick(80);
    expect(calls).toEqual(["नमस्ते, कैसे हैं आप?"]);
    expect(env.speech.heard.buyer).toEqual(["নমস্কার, কেমন আছেন?", "এবার মালের কথা বলি।"]);
    // No "still translating" for the seller: the buyer was already hearing it.
    expect(env.speech.heard.seller.join(" ")).not.toMatch(/अभी|अनुवाद/);
    expect(env.session.state.phase).toBe("listening");
    expect(env.session.desk.record.at(-1)).toMatchObject({ speaker: "seller", translated: "নমস্কার, কেমন আছেন? এবার মালের কথা বলি।" });
  });

  it("a turn with figures never takes the fast path: nothing is heard before the check", async () => {
    const { env, calls } = fastSetup(() => ["should not be used"], DEAL);
    await connect(env);
    await say(env, "buyer", "৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
    await tick(60);
    expect(calls).toEqual([]);
    expect(env.speech.heard.seller.at(-1)).toBe("[hi-IN] ৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
  });

  it("a streamed sentence with a figure stops the fast path; the full check then speaks the turn", async () => {
    const { env } = fastSetup(() => ["নমস্কার। ", "দাম 1500 টাকা।"], { [GREETING]: { intent: "greeting" } });
    await connect(env);
    env.speech.listeners[SELLER.language].onFinal(GREETING);
    await tick(150);
    expect(env.speech.heard.buyer).toEqual(["নমস্কার।", `[bn-IN] ${GREETING}`]);
    expect(env.speech.heard.buyer.join(" ")).not.toMatch(/1500/);
  });

  it("no fast path while Setu waits for an answer (here: per box or per kg?)", async () => {
    const { env, calls } = fastSetup(() => ["x।"], { ...DEAL, "मुझे सोचने दीजिए।": { intent: "smalltalk" } });
    await connect(env);
    await say(env, "buyer", "৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
    await tick(60);
    await say(env, "seller", "रेट चौदह सौ अस्सी।");
    await tick(60);
    expect(env.speech.heard.seller.at(-1)).toMatch(/प्रति बॉक्स या प्रति किलो/);
    await say(env, "seller", "मुझे सोचने दीजिए।");
    await tick(60);
    expect(calls).toEqual([]);
  });
});

describe("sentence splitting and early safety", () => {
  it("splits on sentence ends only, not inside 2.5", async () => {
    const { SentenceSplitter, safeToSpeakEarly } = await import("./fast-translate.js");
    const out: string[] = [];
    const s = new SentenceSplitter((x) => out.push(x));
    for (const chunk of ["आज 2.5 mm की ", "बात। फिर ", "मिलते हैं!", " धन्य", "वाद"]) s.push(chunk);
    s.end();
    expect(out).toEqual(["आज 2.5 mm की बात।", "फिर मिलते हैं!", "धन्यवाद"]);
    expect(safeToSpeakEarly("এবার মালের কথা বলি।", "bn-IN")).toBe(true);
    // "Today" is a date: not before the check.
    expect(safeToSpeakEarly("আজ মালের কথা বলি।", "bn-IN")).toBe(false);
    expect(safeToSpeakEarly("দাম পনেরোশো টাকা।", "bn-IN")).toBe(false);
    expect(safeToSpeakEarly("दाम ज़्यादा है।", "bn-IN")).toBe(false);
  });
});

describe("the seller's Confirm counts once per read-back (12 Dec)", () => {
  it("a tap from an earlier read-back is refused; the card says which read-back it shows", async () => {
    const { phoneRules } = await import("@/lib/deal/state");
    const script = {
      "पचास बॉक्स 6013 ढाई, चौदह सौ अस्सी प्रति बॉक्स, एडवांस पेमेंट, सात दिन में डिलीवरी, GST अलग।": {
        items: [item({ product_code: "E6013", size_mm: 2.5, quantity: 50, quantity_unit: "box", price: 1480, price_unit: "per_box" })],
        terms: { credit_days: null, freight_paid_by: null, delivery_days: 7, gst: "extra" as const, payment_terms: "advance" as const, delivery_place: null },
      },
      "ঠিক আছে, ডিল ফাইনাল।": { intent: "close" as const },
    };
    const phone = new FakePhone();
    const speech = new FakeSpeech();
    const session = new CallSession("s1", SELLER, BUYER, {
      phone, speech, interpreter: new ScriptedInterpreter(script), log: silentLog, interpretTimeoutMs: 50, markGraceMs: 30,
      dealSetup: { rules: phoneRules({ freightPaidBy: "buyer", deliveryPlace: "Kolkata" }) },
    });
    phone.session = session;
    const env = { phone, speech, session };
    await connect(env);
    await say(env, "seller", "पचास बॉक्स 6013 ढाई, चौदह सौ अस्सी प्रति बॉक्स, एडवांस पेमेंट, सात दिन में डिलीवरी, GST अलग।");
    await say(env, "buyer", "ঠিক আছে, ডিল ফাইনাল।");
    const card = session.live().card;
    expect(card).toMatchObject({ status: "reading_back", version: 1 });
    expect(session.confirmBySeller(0)).toBe("STALE_VERSION");
    expect(session.confirmBySeller(card.version)).toBeNull();
    expect(session.confirmBySeller(card.version)).toBe("ALREADY_CONFIRMED");
    await tick(20);
    expect(session.live().card.readBack).toEqual({ seller: true, buyer: null });
  });
});

describe("the buyer speaking out of turn (12 Dec)", () => {
  it("is told to wait in Bengali, and his words reach the seller right after her answer", async () => {
    const env = setup({ ...DEAL, "দামটা একটু বেশি।": { intent: "smalltalk" } });
    await connect(env);
    await say(env, "buyer", "৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
    const asked = await say(env, "seller", "रेट चौदह सौ अस्सी।");
    expect(asked.seller.at(-1)).toMatch(/प्रति बॉक्स या प्रति किलो/);
    // Setu waits on the seller; the buyer speaks anyway.
    const told = await say(env, "buyer", "দামটা একটু বেশি।");
    expect(told.buyer).toEqual(["এক মুহূর্ত, Soumya এখন সেতুকে উত্তর দিচ্ছেন। আপনার কথা তার পরেই পৌঁছে দেওয়া হবে।"]);
    expect(told.seller).toEqual([]);
    // The seller answers; the buyer hears the settled offer, then the seller hears what he said.
    const after = await say(env, "seller", "प्रति बॉक्स।");
    await tick(30);
    expect(after.buyer.join(" ")).toMatch(/1,480/);
    expect(env.speech.heard.seller.at(-1)).toBe("[hi-IN] দামটা একটু বেশি।");
  });
});

describe("an unmatched product on a call (13 Dec)", () => {
  it("is passed on at once; the seller picks it on her card; a second pick is refused", async () => {
    const { phoneRules } = await import("@/lib/deal/state");
    const script = { "एडोर एक सौ सोलह रुपये पर केजी।": { items: [item({ product_code: "Ador", price: 116, price_unit: "per_kg" })] } };
    const phone = new FakePhone();
    const speech = new FakeSpeech();
    const session = new CallSession("s1", SELLER, BUYER, {
      phone, speech, interpreter: new ScriptedInterpreter(script), log: silentLog, interpretTimeoutMs: 50, markGraceMs: 30,
      dealSetup: { rules: phoneRules({ freightPaidBy: "buyer", deliveryPlace: "Kolkata" }) },
      cardContext: { choices: [{ product: "E6013", sizeMm: 2.5, label: "E6013 2.5 mm" }] },
    });
    phone.session = session;
    const env = { phone, speech, session };
    await connect(env);
    const heard = await say(env, "seller", "एडोर एक सौ सोलह रुपये पर केजी।");
    expect(heard.buyer).toEqual(["[bn-IN] एडोर एक सौ सोलह रुपये पर केजी।"]);
    expect(heard.seller.join(" ")).not.toMatch(/कौन सा प्रोडक्ट/);
    const card = session.live().card;
    expect(card.items[0]).toMatchObject({ label: "Ador", unmatched: true });
    expect(card.choices).toEqual([{ product: "E6013", sizeMm: 2.5, label: "E6013 2.5 mm" }]);
    const lineId = card.items[0].id;
    expect(session.pickBySeller(lineId, { product: "E6013", sizeMm: 2.5 })).toBeNull();
    await tick(20);
    expect(session.live().card.items[0]).toMatchObject({ label: "E6013 2.5 mm", unmatched: false });
    expect(session.pickBySeller(lineId, { keep: true })).toBe("NOT_UNMATCHED");
  });
});

describe("Behind the call: a trace for every turn (13 Dec)", () => {
  function traced(opts: { interpreter?: Interpreter; fast?: (text: string) => string[]; hookThrows?: boolean; timeoutMs?: number } = {}) {
    const traces: TurnTrace[] = [];
    const phone = new FakePhone();
    const speech = new FakeSpeech();
    const session = new CallSession("s1", SELLER, BUYER, {
      phone, speech, interpreter: opts.interpreter ?? new ScriptedInterpreter({ ...DEAL, "नमस्ते, कैसे हैं आप?": { intent: "greeting" } }),
      log: silentLog, interpretTimeoutMs: opts.timeoutMs ?? 200, markGraceMs: 30,
      ...(opts.fast ? { fastTranslate: async (input, onText) => { for (const chunk of opts.fast!(input.text)) onText(chunk); } } : {}),
      hooks: { trace: (t) => { if (opts.hookThrows) throw new Error("boom"); traces.push(t); } },
    });
    phone.session = session;
    return { env: { phone, speech, session }, traces };
  }
  const latest = (traces: TurnTrace[], turnId?: number) => [...traces].reverse().find((t) => turnId === undefined || t.turnId === turnId)!;

  it("a full-path turn: the figures are checked against the words, and the AI's translation is marked as such", async () => {
    const { env, traces } = traced();
    await connect(env);
    await say(env, "buyer", "৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
    await tick(20);
    const t = latest(traces);
    expect(t).toMatchObject({ speaker: "buyer", language: "bn-IN", interpreter: { path: "full", staleDropped: 0 }, overrode: false });
    expect(t.heard.text).toBe("৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
    expect(t.checks).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "numbers", status: "ok" }), expect.objectContaining({ kind: "product", status: "ok" })]));
    expect(t.spoken).toEqual([{ leg: "seller", text: "[hi-IN] ৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।", source: "ai" }]);
    expect(t.accepted).toEqual([expect.objectContaining({ what: "E6013 2.5 mm quantity" })]);
    expect(t.seq).not.toBeNull();
  });

  it("a held turn shows our code stepping in: the unit was asked, the figure held back", async () => {
    const { env, traces } = traced();
    await connect(env);
    await say(env, "buyer", "৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
    await say(env, "seller", "रेट चौदह सौ अस्सी।");
    await tick(20);
    const t = latest(traces);
    expect(t.overrode).toBe(true);
    expect(t.checks).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "unit", status: "warn" }), expect.objectContaining({ kind: "held", status: "warn" })]));
    expect(t.spoken.every((s) => s.leg === "seller" && s.source === "template")).toBe(true);
  });

  it("a fast-path turn is traced as such, its speech marked as the AI's translation", async () => {
    const { env, traces } = traced({ fast: () => ["নমস্কার, কেমন আছেন?"], interpreter: new (class extends ScriptedInterpreter {
      async extract(input: ExtractInput) { await tick(30); return super.extract(input); }
    })({ "नमस्ते, कैसे हैं आप?": { intent: "greeting" } }) });
    await connect(env);
    env.speech.listeners[SELLER.language].onFinal("नमस्ते, कैसे हैं आप?");
    await tick(80);
    const t = latest(traces);
    expect(t.interpreter.path).toBe("fast");
    expect(t.spoken[0]).toEqual({ leg: "buyer", text: "নমস্কার, কেমন আছেন?", source: "ai" });
  });

  it("a late result for a timed-out turn shows as dropped, and never changes the deal", async () => {
    const slow: Interpreter = { extract: (input) => new Promise((resolve) => setTimeout(() => resolve(extraction({ transcript_clean: input.text, translation: "x", ...DEAL["৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।"] })), 80)) };
    const { env, traces } = traced({ interpreter: slow, timeoutMs: 30 });
    await connect(env);
    env.speech.listeners[BUYER.language].onFinal("৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
    await tick(150);
    const t = latest(traces);
    expect(t.interpreter).toMatchObject({ path: "none", staleDropped: 1, failed: expect.stringMatching(/repeat/) });
    expect(env.session.desk.deal.lines).toEqual([]);
  });

  it("below the floor is in the seller's trace only, marked private; the buyer never hears it", async () => {
    const { env, traces } = traced();
    await connect(env);
    await say(env, "buyer", "৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
    await say(env, "seller", "रेट चौदह सौ अस्सी।");
    await say(env, "seller", "प्रति बॉक्स।");
    const heard = await say(env, "buyer", "চোদ্দশো টাকা বাক্স, তিরিশ দিনের ক্রেডিট।");
    await tick(20);
    const t = latest(traces);
    const floor = t.checks.find((c) => c.kind === "floor");
    expect(floor).toMatchObject({ status: "warn", private: true });
    expect(t.spoken.filter((s) => s.private).every((s) => s.leg === "seller")).toBe(true);
    for (const sign of FLOOR_SIGNS) expect(heard.buyer.join(" ")).not.toMatch(sign);
  });

  it("a failing trace hook never breaks a turn", async () => {
    const { env } = traced({ hookThrows: true });
    await connect(env);
    const heard = await say(env, "buyer", "৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
    await tick(20);
    expect(heard.seller.at(-1)).toBe("[hi-IN] ৬০১৩, ২.৫ মিমি, পঞ্চাশ বাক্স লাগবে।");
    expect(env.session.state.phase).toBe("listening");
  });
});
