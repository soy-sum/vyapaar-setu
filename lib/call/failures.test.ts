import { expect, it } from "vitest";
import { ApiError } from "./api";
import { describeFailure } from "./failures";
import { loudestWindow, SILENCE_LEVEL, withoutClicks } from "./loudness";

it.each([
  ["NETWORK", "retry"], ["TIMEOUT", "retry"], ["UNAVAILABLE", "retry"], ["RATE_LIMITED", "retry"], ["BAD_RESPONSE", "retry"],
  ["KEY_NOT_SET", "key"], ["KEY_REJECTED", "key"], ["TURN_LIMIT_REACHED", "limit"], ["BAD_REQUEST", "other"],
])("%s is handled as %s", (code, kind) => {
  expect(describeFailure(new ApiError(code, "m")).kind).toBe(kind);
});

it("never shows a raw error", () => {
  expect(describeFailure(new TypeError("x is undefined")).message).toBe("Something went wrong. Please try again.");
});

const RATE = 16_000;
const tone = (seconds: number, level: number) =>
  Float32Array.from({ length: RATE * seconds }, (_, index) => level * Math.sin((2 * Math.PI * 200 * index) / RATE));

it("tells silence and hiss from speech", () => {
  expect(loudestWindow(new Float32Array(RATE), RATE)).toBe(0);
  expect(loudestWindow(new Float32Array(0), RATE)).toBe(0);
  expect(loudestWindow(tone(1, 0.003), RATE)).toBeLessThan(SILENCE_LEVEL);
  expect(loudestWindow(tone(1, 0.05), RATE)).toBeGreaterThan(SILENCE_LEVEL);
});

it("ignores the click of the button", () => {
  const samples = new Float32Array(RATE);
  samples.set(tone(1, 0.3).slice(0, RATE * 0.1), 0);
  samples.set(tone(1, 0.3).slice(0, RATE * 0.05), RATE * 0.94);
  expect(loudestWindow(samples, RATE)).toBeGreaterThan(SILENCE_LEVEL);
  expect(loudestWindow(withoutClicks(samples, RATE), RATE)).toBeLessThan(SILENCE_LEVEL);
  expect(withoutClicks(new Float32Array(100), RATE)).toHaveLength(100);
});

it("hears one short word in a long pause", () => {
  const samples = new Float32Array(RATE * 10);
  samples.set(tone(1, 0.05).slice(0, RATE / 5), RATE * 6);
  expect(loudestWindow(samples, RATE)).toBeGreaterThan(SILENCE_LEVEL);
});
