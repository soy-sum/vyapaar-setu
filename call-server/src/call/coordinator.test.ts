import { describe, expect, it } from "vitest";
import { initialState, step, type Action, type CoordinatorEvent, type CoordinatorState } from "./coordinator.js";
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

function connected() {
  const a = run([{ type: "start" }, { type: "leg", leg: "seller", event: "connected" }, { type: "leg", leg: "buyer", event: "connected" }]);
  const b = playAll(a.state);
  return { state: b.state, actions: [...a.actions, ...b.actions] };
}

describe("coordinator", () => {
  it("rings the seller, greets her while ringing the buyer, then greets both and listens", () => {
    const { state, actions } = connected();
    expect(kinds(actions)).toEqual([
      "dial:seller",
      "say:seller:callingBuyer",
      "dial:buyer",
      "say:buyer:buyerHello",
      "say:seller:buyerJoined",
    ]);
    expect(state.phase).toBe("listening");
  });

  it("relays one speaker at a time: chime and filler to the speaker, translation to the listener", () => {
    let { state } = connected();
    let r = run([{ type: "transcript", leg: "seller", text: "पचास बॉक्स चाहिए?" }], state);
    expect(r.state.phase).toBe("translating");
    expect(kinds(r.actions)).toEqual(["chime:seller", "say:seller:filler", "translate"]);
    const turnId = r.state.turn!.id;

    // The buyer talking over her is ignored until the turn has played.
    r = run([{ type: "transcript", leg: "buyer", text: "হ্যালো" }, { type: "translated", turnId, text: "৫০ বাক্স লাগবে?" }], r.state);
    expect(kinds(r.actions)).toEqual(["speak:buyer"]);
    expect(r.actions[0]).toMatchObject({ text: "৫০ বাক্স লাগবে?" });
    expect(r.state.phase).toBe("speaking");

    r = playAll(r.state);
    expect(r.state.phase).toBe("listening");
    state = r.state;
    r = run([{ type: "transcript", leg: "buyer", text: "হ্যাঁ, লাগবে।" }], state);
    expect(r.state.turn?.speaker).toBe("buyer");
  });

  it("waits for both the filler and the translation to finish before listening again", () => {
    const { state } = connected();
    let r = run([{ type: "transcript", leg: "seller", text: "नमस्ते" }], state);
    const filler = r.state.playing[0];
    r = run([{ type: "translated", turnId: r.state.turn!.id, text: "নমস্কার" }], r.state);
    const turn = r.state.playing.find((m) => m !== filler)!;
    r = run([{ type: "played", leg: "buyer", mark: turn }], r.state);
    expect(r.state.phase).toBe("speaking");
    r = run([{ type: "played", leg: "seller", mark: filler }], r.state);
    expect(r.state.phase).toBe("listening");
  });

  it("ignores empty transcripts and stale translations", () => {
    const { state } = connected();
    expect(run([{ type: "transcript", leg: "seller", text: "  " }], state).state.phase).toBe("listening");
    const r = run([{ type: "transcript", leg: "seller", text: "हाँ" }, { type: "translated", turnId: 999, text: "x" }], state);
    expect(r.state.phase).toBe("translating");
  });

  it("asks the speaker to repeat when translation fails, and the listener hears nothing", () => {
    const { state } = connected();
    let r = run([{ type: "transcript", leg: "buyer", text: "..." }], state);
    r = run([{ type: "translate_failed", turnId: r.state.turn!.id }], r.state);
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
    // A translation finishing late is not spoken to anyone.
    r = run([{ type: "translated", turnId: 1, text: "x" }], r.state);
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
