import { describe, expect, it } from "vitest";
import { isOpen, initialState, step, type Action, type CoordinatorEvent, type CoordinatorState, mayQueue } from "./coordinator.js";
import { PHRASE_KEYS, phraseText } from "./phrases.js";

/** Runs events in order and returns the final state and every action. */
function run(events: CoordinatorEvent[], from: CoordinatorState = initialState()) {
  let state = from;
  const actions: Action[] = [];
  for (const event of events) {
    const result = step(state, event);
    state = result.state;
    actions.push(...result.actions);
  }
  return { state, actions };
}

/** Confirms every mark still playing, as Exotel would. */
function playAll(state: CoordinatorState) {
  return run(state.playing.map((mark) => ({ type: "played", leg: mark.startsWith("seller") ? "seller" : "buyer", mark }) as CoordinatorEvent), state);
}

const kinds = (actions: Action[]) => actions.map((a) => ("leg" in a ? `${a.type}:${a.leg}${"phrase" in a ? `:${a.phrase}` : ""}` : a.type));

/** Runs events, letting all audio finish after each. */
function runPlayed(events: CoordinatorEvent[], from: CoordinatorState = initialState("bn-IN")) {
  let state = from;
  const actions: Action[] = [];
  for (const event of events) {
    const a = run([event], state);
    const b = playAll(a.state);
    state = b.state;
    actions.push(...a.actions, ...b.actions);
  }
  return { state, actions };
}

/** Both phones answered; the buyer is in the opening, the language question has played. */
function opening() {
  return runPlayed([{ type: "start" }, { type: "leg", leg: "seller", event: "connected" }, { type: "leg", leg: "buyer", event: "connected" }]);
}

function connected() {
  const a = opening();
  // Keypad 1: keep Bengali. Keypad 1: consent.
  const b = runPlayed([{ type: "transcript", leg: "buyer", text: "", digit: "1" }, { type: "transcript", leg: "buyer", text: "", digit: "1" }], a.state);
  return { state: b.state, actions: [...a.actions, ...b.actions] };
}

const buyerSays = (text: string): CoordinatorEvent => ({ type: "transcript", leg: "buyer", text });

describe("coordinator", () => {
  it("rings the seller, then the buyer; the buyer hears the disclosure, language check and consent, then both are connected", () => {
    const { state, actions } = connected();
    expect(kinds(actions)).toEqual([
      "dial:seller",
      "say:seller:callingBuyer",
      "dial:buyer",
      "say:seller:buyerAnswered",
      "say:buyer:languageCheck",
      "say:buyer:consent",
      "say:buyer:buyerHello",
      "say:seller:buyerJoined",
    ]);
    expect(state).toMatchObject({ phase: "listening", consent: true, buyerLanguage: "bn-IN" });
  });

  it("relays one speaker at a time: chime and filler to the speaker, translation to the listener", () => {
    let { state } = connected();
    let r = run([{ type: "transcript", leg: "seller", text: "पचास बॉक्स चाहिए?" }], state);
    expect(r.state.phase).toBe("interpreting");
    expect(kinds(r.actions)).toEqual(["chime:seller", "say:seller:filler", "interpret"]);
    const turnId = r.state.turn!.id;

    // The buyer talking over her is kept (12 Dec), not dropped: it becomes his turn once hers has played.
    r = run([{ type: "transcript", leg: "buyer", text: "হ্যালো" }, { type: "interpreted", turnId, outputs: [{ leg: "buyer", text: "৫০ বাক্স লাগবে?" }] }], r.state);
    expect(kinds(r.actions)).toEqual(["speak:buyer"]);
    expect(r.actions[0]).toMatchObject({ text: "৫০ বাক্স লাগবে?" });
    expect(r.state.phase).toBe("speaking");
    expect(r.state.queued).toEqual([{ leg: "buyer", text: "হ্যালো" }]);

    r = playAll(r.state);
    expect(r.state.turn).toMatchObject({ speaker: "buyer", text: "হ্যালো" });
    expect(r.state.queued).toEqual([]);
    state = r.state;
  });

  it("waits for both the filler and the translation to finish before listening again", () => {
    const { state } = connected();
    let r = run([{ type: "transcript", leg: "seller", text: "नमस्ते" }], state);
    const filler = r.state.playing[0];
    r = run([{ type: "interpreted", turnId: r.state.turn!.id, outputs: [{ leg: "buyer", text: "নমস্কার" }] }], r.state);
    const turn = r.state.playing.find((m) => m !== filler)!;
    r = run([{ type: "played", leg: "buyer", mark: turn }], r.state);
    expect(r.state.phase).toBe("speaking");
    r = run([{ type: "played", leg: "seller", mark: filler }], r.state);
    expect(r.state.phase).toBe("listening");
  });

  it("ignores empty transcripts and stale results", () => {
    const { state } = connected();
    expect(run([{ type: "transcript", leg: "seller", text: "  " }], state).state.phase).toBe("listening");
    const r = run([{ type: "transcript", leg: "seller", text: "हाँ" }, { type: "interpreted", turnId: 999, outputs: [] }], state);
    expect(r.state.phase).toBe("interpreting");
  });

  it("after a question, only the person asked may take the next turn", () => {
    const { state } = connected();
    let r = run([{ type: "transcript", leg: "seller", text: "1480" }], state);
    r = run([{ type: "interpreted", turnId: r.state.turn!.id, outputs: [{ leg: "seller", text: "₹1480 — प्रति बॉक्स या प्रति किलो?" }], expect: "seller" }], r.state);
    r = playAll(r.state);
    expect(r.state).toMatchObject({ phase: "listening", expect: "seller" });
    expect(run([{ type: "transcript", leg: "buyer", text: "হ্যালো" }], r.state).state.phase).toBe("listening");
    expect(run([{ type: "transcript", leg: "seller", text: "प्रति बॉक्स" }], r.state).state.phase).toBe("interpreting");
  });

  it("a turn that says nothing to anyone returns to listening once the filler has played", () => {
    const { state } = connected();
    let r = run([{ type: "transcript", leg: "seller", text: "अम्म" }], state);
    r = run([{ type: "interpreted", turnId: r.state.turn!.id, outputs: [] }], r.state);
    expect(r.state.phase).toBe("speaking");
    expect(playAll(r.state).state.phase).toBe("listening");
  });

  it("a key press needs no chime or filler", () => {
    const { state } = connected();
    const r = run([{ type: "transcript", leg: "buyer", text: "", digit: "1" }], state);
    expect(kinds(r.actions)).toEqual(["interpret"]);
    expect(r.state.turn).toMatchObject({ speaker: "buyer", digit: "1" });
  });

  it("marks private lines, and ends as confirmed after the goodbyes", () => {
    const { state } = connected();
    let r = run([{ type: "transcript", leg: "buyer", text: "হ্যাঁ" }], state);
    r = run([{ type: "interpreted", turnId: r.state.turn!.id, finish: true, outputs: [
      { leg: "seller", text: "नोट", private: true },
      { leg: "seller", phrase: "goodbye" },
      { leg: "buyer", phrase: "goodbye" },
    ] }], r.state);
    expect(r.actions[0]).toMatchObject({ type: "speak", leg: "seller", private: true });
    r = playAll(r.state);
    expect(r.state).toMatchObject({ phase: "ended", endReason: "confirmed" });
    expect(kinds(r.actions)).toEqual(["hangup:seller", "hangup:buyer", "ended"]);
  });

  it("asks the speaker to repeat when interpretation fails, and the listener hears nothing", () => {
    const { state } = connected();
    let r = run([{ type: "transcript", leg: "buyer", text: "..." }], state);
    r = run([{ type: "interpret_failed", turnId: r.state.turn!.id }], r.state);
    expect(kinds(r.actions)).toEqual(["say:buyer:repeat"]);
    expect(playAll(r.state).state.phase).toBe("listening");
  });

  it("ends at once if the seller does not answer, without ringing the buyer", () => {
    const { state, actions } = run([{ type: "start" }, { type: "leg", leg: "seller", event: "no_answer" }]);
    expect(state).toMatchObject({ phase: "ended", endReason: "seller_no_answer" });
    expect(kinds(actions)).toEqual(["dial:seller", "ended"]);
  });

  it("tells the seller when the buyer is busy, then hangs up", () => {
    let r = run([{ type: "start" }, { type: "leg", leg: "seller", event: "connected" }, { type: "leg", leg: "buyer", event: "busy" }]);
    expect(kinds(r.actions).slice(-1)).toEqual(["say:seller:buyerBusy"]);
    expect(r.state.phase).toBe("ending");
    r = playAll(r.state);
    expect(kinds(r.actions)).toEqual(["hangup:seller", "ended"]);
    expect(r.state.endReason).toBe("buyer_busy");
  });

  it("tells the seller when the buyer does not answer", () => {
    const r = run([{ type: "start" }, { type: "leg", leg: "seller", event: "connected" }, { type: "leg", leg: "buyer", event: "no_answer" }]);
    expect(kinds(r.actions).slice(-1)).toEqual(["say:seller:buyerNoAnswer"]);
    expect(playAll(r.state).state.endReason).toBe("buyer_no_answer");
  });

  it("tells the other side when a leg drops mid-call, then ends cleanly", () => {
    const { state } = connected();
    let r = run([{ type: "transcript", leg: "seller", text: "हाँ" }, { type: "leg", leg: "buyer", event: "ended" }], state);
    expect(kinds(r.actions).slice(-1)).toEqual(["say:seller:lineDropped"]);
    // A result finishing late is not spoken to anyone.
    r = run([{ type: "interpreted", turnId: 1, outputs: [{ leg: "seller", text: "x" }] }], r.state);
    expect(r.actions).toEqual([]);
    r = playAll(r.state);
    expect(r.state).toMatchObject({ phase: "ended", endReason: "buyer_hung_up" });
    expect(kinds(r.actions)).toEqual(["hangup:seller", "ended"]);
  });

  it("ends without waiting if the other side also hangs up during the goodbye", () => {
    const { state } = connected();
    const r = run([{ type: "leg", leg: "seller", event: "ended" }, { type: "leg", leg: "buyer", event: "ended" }], state);
    expect(r.state).toMatchObject({ phase: "ended", endReason: "seller_hung_up" });
  });

  it("hangs up a buyer who connects after the seller has left", () => {
    let r = run([{ type: "start" }, { type: "leg", leg: "seller", event: "connected" }, { type: "leg", leg: "seller", event: "ended" }]);
    expect(r.state.phase).toBe("ended");
    r = run([{ type: "leg", leg: "buyer", event: "connected" }], r.state);
    expect(kinds(r.actions)).toEqual(["hangup:buyer"]);
  });

  it("never changes the state it was given", () => {
    const { state } = connected();
    const copy = structuredClone(state);
    step(state, { type: "transcript", leg: "seller", text: "हाँ" });
    expect(state).toEqual(copy);
  });
});

describe("buyer opening", () => {
  it("accepts the saved language by voice, then consent by voice", () => {
    const r = runPlayed([buyerSays("হ্যাঁ"), buyerSays("হ্যাঁ, ঠিক আছে")], opening().state);
    expect(r.state).toMatchObject({ phase: "listening", consent: true, buyerLanguage: "bn-IN" });
    expect(r.actions.some((a) => a.type === "set_language")).toBe(false);
  });

  it("understands yes and language names as Sarvam may write them", async () => {
    const { yesNo, namedLanguage } = await import("./answers.js");
    expect(yesNo("Hyan.")).toBe("yes");
    expect(namedLanguage("Hyan, Banglay kotha bolun.")).toBe("bn-IN");
    expect(namedLanguage("হিন্দিতে বলুন")).toBe("hi-IN");
    expect(namedLanguage("ইংলিশে বলুন")).toBe("en-IN");
    expect(namedLanguage("হিন্দি না, বাংলা")).toBeNull();
  });

  it("switches language when the buyer names one, or presses its key", () => {
    let r = runPlayed([buyerSays("হিন্দিতে বলুন")], opening().state);
    expect(r.actions).toContainEqual({ type: "set_language", leg: "buyer", language: "hi-IN" });
    expect(r.state).toMatchObject({ phase: "buyer_consent", buyerLanguage: "hi-IN" });
    // Keys for a Bengali buyer: 1 Bengali, 2 Hindi, 3 English.
    r = runPlayed([{ type: "transcript", leg: "buyer", text: "", digit: "3" }], opening().state);
    expect(r.state.buyerLanguage).toBe("en-IN");
  });

  it("a no to the language asks which one; three unclear answers keep the saved language", () => {
    let r = runPlayed([buyerSays("না")], opening().state);
    expect(kinds(r.actions)).toEqual(["say:buyer:languageChoices"]);
    r = runPlayed([buyerSays("ইয়ে মানে"), buyerSays("হুম"), buyerSays("আচ্ছা দেখি")], opening().state);
    expect(r.state).toMatchObject({ phase: "buyer_consent", buyerLanguage: "bn-IN" });
  });

  it("a no to consent ends the call politely: goodbye to the buyer, the seller is told", () => {
    const a = run([buyerSays("হ্যাঁ")], opening().state);
    let r = runPlayed([], playAll(a.state).state);
    r = run([buyerSays("না")], r.state);
    expect(kinds(r.actions)).toEqual(["say:buyer:consentDeclined", "say:seller:buyerDeclined"]);
    expect(r.state.consent).toBe(false);
    r = playAll(r.state);
    expect(r.state).toMatchObject({ phase: "ended", endReason: "buyer_declined" });
    expect(kinds(r.actions)).toEqual(["hangup:seller", "hangup:buyer", "ended"]);
  });

  it("unclear consent is asked again, then the keypad is offered, then it ends without consent", () => {
    let r = runPlayed([buyerSays("হ্যাঁ")], opening().state);
    r = runPlayed([{ type: "transcript", leg: "buyer", text: "", unclear: true }], r.state);
    expect(kinds(r.actions)[0]).toBe("say:buyer:consent");
    r = runPlayed([buyerSays("কী বললেন")], r.state);
    expect(kinds(r.actions)[0]).toBe("say:buyer:keypadHint");
    r = runPlayed([buyerSays("মানে")], r.state);
    expect(r.state.endReason).toBe("buyer_declined");
  });

  it("only the buyer is heard in the opening, by voice once the question has played, by key at any time", () => {
    const start = run([{ type: "start" }, { type: "leg", leg: "seller", event: "connected" }, { type: "leg", leg: "buyer", event: "connected" }]);
    expect(isOpen(start.state, "buyer")).toBe(false); // question still playing
    expect(run([buyerSays("হ্যাঁ")], start.state).state.phase).toBe("buyer_language");
    expect(run([{ type: "transcript", leg: "buyer", text: "", digit: "1" }], start.state).state.phase).toBe("buyer_consent");
    const played = playAll(start.state).state;
    expect(isOpen(played, "buyer")).toBe(true);
    expect(isOpen(played, "seller")).toBe(false);
    expect(run([{ type: "transcript", leg: "seller", text: "हाँ" }], played).state.phase).toBe("buyer_language");
  });

  it("tells the seller if the buyer hangs up during the opening", () => {
    const r = run([{ type: "leg", leg: "buyer", event: "ended" }], opening().state);
    expect(kinds(r.actions)).toEqual(["say:seller:lineDropped"]);
    expect(playAll(r.state).state.endReason).toBe("buyer_hung_up");
  });

  it("unclear speech in the relay goes to the desk without chime or filler", () => {
    const r = run([{ type: "transcript", leg: "seller", text: "", unclear: true }], connected().state);
    expect(kinds(r.actions)).toEqual(["interpret"]);
  });
});

describe("phrases", () => {
  it("exist for every key in all six languages, with names filled in", () => {
    for (const language of ["hi-IN", "bn-IN", "en-IN", "mr-IN", "pa-IN", "kn-IN"] as const) {
      for (const key of PHRASE_KEYS) {
        const text = phraseText(key, language, { seller: "Soumya", buyer: "Abhinav", other: "Abhinav" });
        expect(text).not.toMatch(/[{}]/);
        expect(text.length).toBeGreaterThan(5);
      }
    }
    expect(phraseText("buyerJoined", "hi-IN", { seller: "Soumya", buyer: "Abhinav", other: "Abhinav" })).toBe("Abhinav जी जुड़ गए हैं। अब आप बोलिए।");
  });
});

describe("slow interpretation", () => {
  it("tells the speaker it is still coming, and waits for that line too", () => {
    const { state } = connected();
    let r = run([{ type: "transcript", leg: "buyer", text: "হ্যাঁ" }], state);
    const turnId = r.state.turn!.id;
    r = run([{ type: "still_working", turnId }], r.state);
    expect(kinds(r.actions)).toEqual(["say:buyer:stillWorking"]);
    // A stale or finished turn gets nothing.
    expect(run([{ type: "still_working", turnId: 999 }], r.state).actions).toEqual([]);
    r = run([{ type: "interpreted", turnId, outputs: [{ leg: "seller", text: "हाँ" }] }], r.state);
    expect(run([{ type: "still_working", turnId }], r.state).actions).toEqual([]);
    r = playAll(r.state);
    expect(r.state.phase).toBe("listening");
  });
});

describe("returning buyer (SPEC 14.4)", () => {
  it("skips the language check: one line with the AI note and consent", () => {
    const r = runPlayed([{ type: "start" }, { type: "leg", leg: "seller", event: "connected" }, { type: "leg", leg: "buyer", event: "connected" }], initialState("bn-IN", true));
    expect(kinds(r.actions)).toEqual(["dial:seller", "say:seller:callingBuyer", "dial:buyer", "say:seller:buyerAnswered", "say:buyer:returningConsent"]);
    expect(r.state.phase).toBe("buyer_consent");
    const yes = runPlayed([{ type: "transcript", leg: "buyer", text: "", digit: "1" }], r.state);
    expect(yes.state).toMatchObject({ phase: "listening", consent: true, buyerLanguage: "bn-IN" });
  });

  it("asks again with the same short line, and a no still ends the call politely", () => {
    const r = runPlayed([{ type: "start" }, { type: "leg", leg: "seller", event: "connected" }, { type: "leg", leg: "buyer", event: "connected" }], initialState("bn-IN", true));
    const unclear = runPlayed([{ type: "transcript", leg: "buyer", text: "কী?" }], r.state);
    expect(kinds(unclear.actions)[0]).toBe("say:buyer:returningConsent");
    const no = run([{ type: "transcript", leg: "buyer", text: "না" }], r.state);
    expect(kinds(no.actions)).toEqual(["say:buyer:consentDeclined", "say:seller:buyerDeclined"]);
  });
});

describe("speech out of turn (12 Dec)", () => {
  it("while Setu waits on the seller, the buyer is told once to wait, and his words go right after her answer", () => {
    let { state } = connected();
    let r = run([{ type: "transcript", leg: "seller", text: "रेट चौदह सौ अस्सी।" }], state);
    // Setu asks the seller a question (per box or per kg?): only she may answer now.
    r = run([{ type: "interpreted", turnId: r.state.turn!.id, outputs: [{ leg: "seller", text: "प्रति बॉक्स या प्रति किलो?" }], expect: "seller" }], r.state);
    r = playAll(r.state);
    expect(r.state).toMatchObject({ phase: "listening", expect: "seller" });
    r = run([{ type: "transcript", leg: "buyer", text: "আমি একটা কথা বলি?" }], r.state);
    expect(kinds(r.actions)).toEqual(["say:buyer:waitTurn"]);
    r = run([{ type: "transcript", leg: "buyer", text: "দামটা বেশি।" }], playAll(r.state).state);
    expect(kinds(r.actions)).toEqual([]);
    // Her answer is taken first; once it has played, both of his lines go, as one turn.
    r = run([{ type: "transcript", leg: "seller", text: "प्रति बॉक्स।" }], r.state);
    expect(r.state.turn).toMatchObject({ speaker: "seller", text: "प्रति बॉक्स।" });
    r = run([{ type: "interpreted", turnId: r.state.turn!.id, outputs: [{ leg: "buyer", text: "প্রতি বাক্স ₹1,480" }] }], r.state);
    r = playAll(r.state);
    expect(r.state.turn).toMatchObject({ speaker: "buyer", text: "আমি একটা কথা বলি? দামটা বেশি।" });
    expect(r.state.queued).toEqual([]);
  });

  it("a leg is heard for later only while nothing plays to it", () => {
    let { state } = connected();
    let r = run([{ type: "transcript", leg: "seller", text: "नमस्ते" }], state);
    expect(mayQueue(r.state, "buyer")).toBe(true);
    // The filler is playing to the seller: her own line is not listened to meanwhile.
    expect(mayQueue(r.state, "seller")).toBe(false);
    r = run([{ type: "interpreted", turnId: r.state.turn!.id, outputs: [{ leg: "buyer", text: "নমস্কার" }] }], r.state);
    expect(mayQueue(r.state, "buyer")).toBe(false);
  });
});
