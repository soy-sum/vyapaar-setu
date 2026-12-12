import { describe, expect, it } from "vitest";
import type { Extraction } from "@/lib/deal/types";
import type { ExtractInput } from "@/lib/providers/types";
import { silentLog } from "../log.js";
import type { Interpreter } from "./deal-desk.js";
import { backupAfterMs, modelsFromEnv, parseModel, RacingInterpreter } from "./race.js";

const INPUT: ExtractInput = { text: "हाँ", party: "seller", from: "hi-IN", to: "bn-IN", context: "" };
const answer = (translation: string) => ({ translation }) as Extraction;

/** Answers (or fails) after a delay, and counts how often it was asked. */
function model(ms: number, result: "ok" | "error", label: string): Interpreter & { calls: number } {
  const m = {
    calls: 0,
    extract: () => {
      m.calls++;
      return new Promise<Extraction>((resolve, reject) => setTimeout(() => (result === "ok" ? resolve(answer(label)) : reject(new Error(`${label} failed`))), ms));
    },
  };
  return m;
}

const race = (primary: Interpreter, backup: Interpreter | null, after = 30) =>
  new RacingInterpreter({ name: "default", interpreter: primary }, backup ? { name: "backup", interpreter: backup } : null, silentLog, after);

describe("default + backup interpreter", () => {
  it("a quick default answers alone; the backup is never asked", async () => {
    const backup = model(5, "ok", "B");
    const r = race(model(5, "ok", "A"), backup);
    expect((await r.extract(INPUT)).translation).toBe("A");
    expect(backup.calls).toBe(0);
    expect(r.lastAnswer()).toMatchObject({ model: "default", raced: false });
  });

  it("a slow default: the backup starts at the threshold, and the first answer wins", async () => {
    const r = race(model(200, "ok", "A"), model(10, "ok", "B"));
    expect((await r.extract(INPUT)).translation).toBe("B");
    expect(r.lastAnswer()).toMatchObject({ model: "backup", raced: true });
  });

  it("the default can still win after the backup has started", async () => {
    const r = race(model(45, "ok", "A"), model(200, "ok", "B"));
    expect((await r.extract(INPUT)).translation).toBe("A");
    expect(r.lastAnswer()).toMatchObject({ model: "default", raced: true });
  });

  it("a failing default asks the backup at once, without waiting for the threshold", async () => {
    const backup = model(5, "ok", "B");
    const r = race(model(1, "error", "A"), backup, 10_000);
    const began = Date.now();
    expect((await r.extract(INPUT)).translation).toBe("B");
    expect(Date.now() - began).toBeLessThan(500);
  });

  it("an invalid answer (one that fails the checks throws) is ignored and the other is awaited", async () => {
    const r = race(model(40, "error", "A"), model(80, "ok", "B"));
    expect((await r.extract(INPUT)).translation).toBe("B");
  });

  it("fails only when every model has failed", async () => {
    await expect(race(model(1, "error", "A"), model(1, "error", "B")).extract(INPUT)).rejects.toThrow("failed");
    await expect(race(model(1, "error", "A"), null).extract(INPUT)).rejects.toThrow("A failed");
  });
});

describe("models from .env", () => {
  it("default is Gemini by name; other providers by prefix, each with its own key", () => {
    expect(parseModel("gemini-2.5-flash-lite")).toEqual({ provider: "gemini", model: "gemini-2.5-flash-lite" });
    expect(parseModel("anthropic:claude-haiku-5-5")).toEqual({ provider: "anthropic", model: "claude-haiku-5-5" });
    const env = { GEMINI_API_KEY: "g", INTERPRETER_MODEL: "gemini-2.5-flash-lite", INTERPRETER_BACKUP_MODEL: "gemini-3.1-flash-lite" };
    expect(modelsFromEnv(env)).toEqual({
      primary: { provider: "gemini", model: "gemini-2.5-flash-lite", apiKey: "g" },
      backup: { provider: "gemini", model: "gemini-3.1-flash-lite", apiKey: "g" },
    });
    expect(modelsFromEnv({ GEMINI_API_KEY: "g" })).toMatchObject({ primary: { model: "gemini-3.5-flash-lite" }, backup: null });
  });

  it("names the missing key for a provider instead of guessing", () => {
    expect(() => modelsFromEnv({ GEMINI_API_KEY: "g", INTERPRETER_BACKUP_MODEL: "anthropic:claude-haiku-5-5" })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => modelsFromEnv({})).toThrow(/GEMINI_API_KEY/);
  });

  it("by default asks both at once; the first valid answer wins and the other is not awaited", async () => {
    const primary = model(80, "ok", "A");
    const backup = model(10, "ok", "B");
    const r = race(primary, backup, 0);
    expect((await r.extract(INPUT)).translation).toBe("B");
    expect([primary.calls, backup.calls]).toEqual([1, 1]);
    expect(r.lastAnswer()).toMatchObject({ model: "backup", raced: true });
    const alone = race(model(5, "ok", "A"), null, 0);
    expect((await alone.extract(INPUT)).translation).toBe("A");
  });

  it("the delay setting: unset, 0 or nonsense means both at once; a number waits", () => {
    expect([backupAfterMs(undefined), backupAfterMs("0"), backupAfterMs("abc"), backupAfterMs("-5"), backupAfterMs("1500")]).toEqual([0, 0, 0, 0, 1500]);
  });

  it("Groq and Cerebras only when named, each with its own key and address", () => {
    expect(parseModel("groq:openai/gpt-oss-20b")).toEqual({ provider: "openai", model: "openai/gpt-oss-20b", baseUrl: "https://api.groq.com/openai/v1", keyName: "GROQ_API_KEY" });
    expect(parseModel("cerebras:llama-4-scout")).toMatchObject({ baseUrl: "https://api.cerebras.ai/v1", keyName: "CEREBRAS_API_KEY" });
    expect(() => modelsFromEnv({ INTERPRETER_MODEL: "groq:x", OPENAI_API_KEY: "sk-test" })).toThrow(/GROQ_API_KEY/);
    expect(modelsFromEnv({ INTERPRETER_MODEL: "groq:x", GROQ_API_KEY: "gsk_test" }).primary).toMatchObject({ apiKey: "gsk_test", baseUrl: "https://api.groq.com/openai/v1" });
  });
});
