import { describe, expect, it } from "vitest";
import { readPlace } from "./place";

describe("a buyer's or seller's city and state", () => {
  it("only what was sent changes; empty clears; a state must be on the list", () => {
    expect(readPlace({ city: " Kolkata ", state: "West Bengal" })).toEqual({ city: "Kolkata", state: "West Bengal" });
    expect(readPlace({ city: "", state: "" })).toEqual({ city: null, state: null });
    expect(readPlace({ city: "Ludhiana" })).toEqual({ city: "Ludhiana" });
    expect(() => readPlace({ state: "Bengal" })).toThrow();
  });
});
