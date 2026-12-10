import { describe, expect, it } from "vitest";
import { gstType, isState, splitGst, STATES } from "./gst";

describe("GST type", () => {
  it("is CGST + SGST within a state and IGST across states", () => {
    expect(gstType("Punjab", "Punjab")).toBe("cgst_sgst");
    expect(gstType("Punjab", "West Bengal")).toBe("igst");
  });

  it("is unknown when either state is missing or not a state", () => {
    expect(gstType("Punjab", null)).toBeNull();
    expect(gstType(undefined, "West Bengal")).toBeNull();
    expect(gstType("Punjab", "Kolkata")).toBeNull();
  });

  it("splits into halves that add up to the paisa", () => {
    expect(splitGst(1332001, "cgst_sgst")).toEqual({ cgst: 666001, sgst: 666000 });
    expect(splitGst(1332000, "igst")).toEqual({ igst: 1332000 });
    expect(splitGst(1332000, null)).toEqual({ gst: 1332000 });
  });

  it("lists every state and union territory once", () => {
    expect(STATES).toHaveLength(36);
    expect(new Set(STATES).size).toBe(36);
    expect(isState("West Bengal")).toBe(true);
  });
});
