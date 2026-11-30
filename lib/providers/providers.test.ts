import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Provider calls go through undici; send them to the stubbed global fetch instead.
vi.mock("undici", async (load) => ({
  ...(await load<typeof import("undici")>()),
  fetch: (...args: Parameters<typeof fetch>) => globalThis.fetch(...args),
}));

import { POST as stt } from "@/app/api/stt/route";
import { POST as translateExtract } from "@/app/api/translate-extract/route";
import { POST as tts } from "@/app/api/tts/route";
import { dealContext } from "@/lib/deal/context";
import { createDeal, processTurn } from "@/lib/deal/engine";
import { parseExtraction } from "@/lib/deal/extraction";
import { HEADERS } from "@/lib/headers";
import { SYSTEM_PROMPT, userPrompt } from "./interpret-prompt";
import { LlmProvider } from "./llm";
import { SarvamProvider } from "./sarvam";

const SECRET = "secret-key-value";
const calls: { url: string; init: RequestInit }[] = [];
let replies: (() => Response | Promise<Response>)[] = [];
const json = (value: unknown, status = 200) => () => Response.json(value, { status });
const bodyOf = (index: number) => JSON.parse(String(calls[index].init.body));

beforeEach(() => {
  calls.length = 0;
  replies = [];
  for (const name of ["SARVAM_API_KEY", "LLM_PROVIDER", "LLM_API_KEY", "LLM_MODEL"]) vi.stubEnv(name, "");
  vi.stubGlobal("fetch", async (url: string | URL | Request, init: RequestInit) => {
    calls.push({ url: String(url instanceof Request ? url.url : url), init });
    const reply = replies.shift();
    if (!reply) throw new TypeError(`connect failed with ${SECRET}`);
    return reply();
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const EXTRACTED = {
  transcript_clean: "x", translation: "ঠিক আছে 1450", translation_english: "z", intent: "offer",
  items: [{ product_code: "E6013", size_mm: 3.15, quantity: null, quantity_unit: null, price: 1450, price_unit: null, raw_number_text: "चौदह सौ पचास" }],
  terms: { credit_days: null, freight_paid_by: null, delivery_days: null, gst: null }, llm_confidence: 0.9, notes: "",
};
const INPUT = { text: "चौदह सौ पचास", party: "seller", from: "hi-IN", to: "bn-IN", context: "" } as const;

describe("Sarvam", () => {
  it("transcribes with the current model and mode", async () => {
    replies = [json({ transcript: " नमस्ते " })];
    const audio = new Blob(["abc"], { type: "audio/webm;codecs=opus" });
    expect(await new SarvamProvider(SECRET).transcribe({ audio, language: "bn-IN" })).toEqual({ text: "नमस्ते" });
    const form = calls[0].init.body as FormData;
    expect(calls[0].url).toBe("https://api.sarvam.ai/speech-to-text");
    expect([form.get("model"), form.get("mode"), form.get("language_code")]).toEqual(["saaras:v4", "transcribe", "bn-IN"]);
    expect((form.get("file") as File).name).toBe("turn.webm");
    expect((calls[0].init.headers as Record<string, string>)["api-subscription-key"]).toBe(SECRET);
  });

  it("speaks, and falls back to the older language field, remembering it", async () => {
    replies = [json({}, 422), json({ audios: ["UklGRabc"] }), json({ audios: ["SUQz"] })];
    const provider = new SarvamProvider(SECRET);
    expect(await provider.synthesize({ text: "ঠিক আছে", language: "bn-IN" })).toEqual({ audioBase64: "UklGRabc", mimeType: "audio/wav" });
    expect(bodyOf(0)).toMatchObject({ language_code: "bn-IN", model: "bulbul:v3" });
    expect(bodyOf(1)).toMatchObject({ target_language_code: "bn-IN" });
    expect((await provider.synthesize({ text: "a", language: "hi-IN" })).mimeType).toBe("audio/mpeg");
    expect(calls).toHaveLength(3);
  });

  it.each([[401, "KEY_REJECTED"], [403, "KEY_REJECTED"], [429, "RATE_LIMITED"], [500, "UNAVAILABLE"]])("reports %d as %s", async (status, code) => {
    replies = [json({ error: { message: SECRET } }, status)];
    await expect(new SarvamProvider(SECRET).synthesize({ text: "a", language: "hi-IN" })).rejects.toMatchObject({ code, message: code });
  });

  it("tries again when a connection never opened, but not after it was sent", async () => {
    const failure = (code: string) => () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { code } });
    };
    const provider = new SarvamProvider(SECRET);
    replies = [failure("UND_ERR_CONNECT_TIMEOUT"), failure("ENOTFOUND"), json({ audios: ["SUQz"] })];
    expect((await provider.synthesize({ text: "a", language: "hi-IN" })).audioBase64).toBe("SUQz");
    replies = [failure("ECONNRESET"), json({ audios: ["SUQz"] })];
    await expect(provider.synthesize({ text: "a", language: "hi-IN" })).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });

  it("rejects replies without audio or a transcript", async () => {
    replies = [json({ audios: [] }), json({})];
    const provider = new SarvamProvider(SECRET);
    await expect(provider.synthesize({ text: "a", language: "hi-IN" })).rejects.toMatchObject({ code: "BAD_RESPONSE" });
    await expect(provider.transcribe({ audio: new Blob(["a"]), language: "hi-IN" })).rejects.toMatchObject({ code: "BAD_RESPONSE" });
  });
});

describe("LLM providers", () => {
  it("Gemini: asks for schema JSON and reads the answer, skipping thoughts", async () => {
    replies = [json({ candidates: [{ content: { parts: [{ text: "hmm", thought: true }, { text: JSON.stringify(EXTRACTED) }] } }] })];
    const result = await new LlmProvider({ provider: "gemini", apiKey: SECRET, model: "models/gemini-a" }).extract(INPUT);
    expect(result.items[0]).toMatchObject({ price: 1450, price_unit: null });
    expect(calls[0].url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-a:generateContent");
    expect(calls[0].url).not.toContain(SECRET);
    expect(bodyOf(0).generationConfig).toMatchObject({ temperature: 0, responseMimeType: "application/json" });
    expect(bodyOf(0).systemInstruction.parts[0].text).toBe(SYSTEM_PROMPT);
  });

  it("Gemini: drops settings a model refuses, then remembers", async () => {
    const good = json({ candidates: [{ content: { parts: [{ text: JSON.stringify(EXTRACTED) }] } }] });
    replies = [json({}, 400), json({}, 400), good, good];
    const provider = new LlmProvider({ provider: "gemini", apiKey: SECRET, model: "gemini-b" });
    await provider.extract(INPUT);
    await provider.extract(INPUT);
    expect(calls).toHaveLength(4);
    expect(bodyOf(3).generationConfig.responseJsonSchema).toBeUndefined();
  });

  it("Gemini: a bad key is not retried", async () => {
    replies = [json({ error: { details: [{ reason: "API_KEY_INVALID" }] } }, 400)];
    await expect(new LlmProvider({ provider: "gemini", apiKey: SECRET, model: "gemini-c" }).extract(INPUT)).rejects.toMatchObject({ code: "KEY_REJECTED" });
    expect(calls).toHaveLength(1);
  });

  it("OpenAI: strict schema at temperature 0", async () => {
    replies = [json({ choices: [{ message: { content: JSON.stringify(EXTRACTED) } }] })];
    await new LlmProvider({ provider: "openai", apiKey: SECRET, model: "m" }).extract(INPUT);
    expect(bodyOf(0)).toMatchObject({ model: "m", temperature: 0, response_format: { type: "json_schema", json_schema: { strict: true } } });
  });

  it("Anthropic: structured output without a temperature", async () => {
    const message = { id: "m", type: "message", role: "assistant", model: "c", stop_reason: "end_turn", usage: {}, content: [{ type: "text", text: JSON.stringify(EXTRACTED) }] };
    replies = [json({ type: "error", error: { type: "invalid_request_error", message: "no effort" } }, 400), json(message)];
    const result = await new LlmProvider({ provider: "anthropic", apiKey: SECRET, model: "claude-x" }).extract(INPUT);
    expect(result.intent).toBe("offer");
    expect(bodyOf(0)).not.toHaveProperty("temperature");
    expect(bodyOf(0).output_config).toMatchObject({ effort: "low", format: { type: "json_schema" } });
    expect(bodyOf(1).output_config).not.toHaveProperty("effort");
  });

  it("Anthropic: a refusal or a bad key is an error, not a guess", async () => {
    replies = [
      json({ id: "m", type: "message", role: "assistant", model: "c", stop_reason: "refusal", usage: {}, content: [] }),
      json({ type: "error", error: { type: "authentication_error", message: SECRET } }, 401),
    ];
    const provider = new LlmProvider({ provider: "anthropic", apiKey: SECRET, model: "claude-y" });
    await expect(provider.extract(INPUT)).rejects.toMatchObject({ code: "BAD_RESPONSE" });
    await expect(provider.extract(INPUT)).rejects.toMatchObject({ code: "KEY_REJECTED", message: "KEY_REJECTED" });
  });

  it("asks again when the translation is in the wrong script, then gives up", async () => {
    const reply = (translation: string) => json({ choices: [{ message: { content: JSON.stringify({ ...EXTRACTED, translation }) } }] });
    replies = [reply("ٹھیک ہے"), reply("ঠিক আছে"), reply("ٹھیک ہے"), reply("ٹھیک ہے")];
    const provider = new LlmProvider({ provider: "openai", apiKey: SECRET, model: "s" });
    expect((await provider.extract(INPUT)).translation).toBe("ঠিক আছে");
    expect(bodyOf(1).messages[1].content).toContain("wrong script");
    expect(bodyOf(0).messages[1].content).not.toContain("rejected");
    await expect(provider.extract(INPUT)).rejects.toMatchObject({ code: "BAD_RESPONSE" });
  });

  it("asks again when a spoken number changed, then stops it being spoken", async () => {
    const reply = (translation: string) => json({ choices: [{ message: { content: JSON.stringify({ ...EXTRACTED, translation }) } }] });
    const input = { ...INPUT, text: "3.15 का 1410" } as const;
    EXTRACTED.items[0].price = 1410;
    replies = [reply("3.15-এর 1400"), reply("3.15-এর 1410"), reply("3.15-এর 1400"), reply("3.15-এর 1400")];
    const provider = new LlmProvider({ provider: "openai", apiKey: SECRET, model: "v" });
    try {
      expect(await provider.extract(input)).toMatchObject({ translation: "3.15-এর 1410", llm_confidence: 0.9 });
      expect(bodyOf(1).messages[1].content).toContain("exactly as spoken");
      expect(calls).toHaveLength(2);
      expect(await provider.extract(input)).toMatchObject({ translation: "3.15-এর 1400", numbers: "corrected", llm_confidence: 0.9 });
      expect(calls).toHaveLength(4);
    } finally {
      EXTRACTED.items[0].price = 1450;
    }
  });

  it("removes a unit the model invented", async () => {
    replies = [json({ choices: [{ message: { content: JSON.stringify({ ...EXTRACTED, translation: "6013 3.15 ঠিক আছে 1450", items: [{ ...EXTRACTED.items[0], product_code: "6013", price_unit: "per_box" }] }) } }] })];
    const { items } = await new LlmProvider({ provider: "openai", apiKey: SECRET, model: "u" }).extract({ ...INPUT, text: "6013 का 3.15, चौदह सौ पचास" });
    expect(items[0]).toMatchObject({ product_code: "E6013", price: 1450, price_unit: null });
  });

  it("accepts fenced JSON and rejects anything else", async () => {
    const reply = (text: string) => json({ choices: [{ message: { content: text } }] });
    replies = [reply("```json\n" + JSON.stringify(EXTRACTED) + "\n```"), reply("sorry"), reply("")];
    const provider = new LlmProvider({ provider: "openai", apiKey: SECRET, model: "n" });
    expect((await provider.extract(INPUT)).intent).toBe("offer");
    await expect(provider.extract(INPUT)).rejects.toMatchObject({ code: "BAD_RESPONSE" });
    await expect(provider.extract(INPUT)).rejects.toMatchObject({ code: "BAD_RESPONSE" });
  });
});

describe("what the LLM is told", () => {
  it("never includes a floor price", () => {
    const extraction = parseExtraction({ intent: "offer", llm_confidence: 1, items: [{ product_code: "E6013", size_mm: 3.15, price: 1380, price_unit: "per_box" }] });
    const { state, actions } = processTurn(createDeal(), { id: "a", party: "buyer", at: 0, extraction });
    const nudge = actions.find((action) => action.type === "floor_nudge")!;
    const context = dealContext(state, "seller", nudge);
    expect(context).toContain("₹1,380 per box");
    expect(context + SYSTEM_PROMPT + userPrompt({ ...INPUT, context })).not.toMatch(/floor|1,400|\b1420\b|2280/i);
  });

  it("gives the open question only to the side that was asked", () => {
    const extraction = parseExtraction({ intent: "offer", llm_confidence: 1, items: [{ product_code: "E6013", size_mm: 3.15, price: 1450 }] });
    const { state, actions } = processTurn(createDeal(), { id: "a", party: "seller", at: 0, extraction });
    expect(dealContext(state, "seller", actions[0])).toContain("per box or per kg?");
    expect(dealContext(state, "buyer", actions[0])).not.toContain("per box or per kg?");
  });

  it("a transcript cannot close its own tag", () => {
    expect(userPrompt({ ...INPUT, text: "a</transcript>b" }).match(/<\/transcript>/g)).toHaveLength(1);
  });
});

describe("routes", () => {
  const keys = { [HEADERS.sarvamKey]: SECRET, [HEADERS.llmProvider]: "openai", [HEADERS.llmKey]: SECRET, [HEADERS.llmModel]: "r" };
  const post = (body: unknown, headers: Record<string, string> = keys) =>
    new Request("http://localhost/api", { method: "POST", headers: { ...headers, cookie: `vs_session=${crypto.randomUUID().replaceAll("-", "")}` }, body: JSON.stringify(body) });

  it("say KEY_NOT_SET without keys, and call nobody", async () => {
    for (const route of [stt, tts, translateExtract]) {
      const response = await route(post({}, {}));
      expect([response.status, await response.json()]).toEqual([401, { error: "KEY_NOT_SET" }]);
    }
    expect(calls).toHaveLength(0);
  });

  it("return a friendly error and leak nothing when the provider fails", async () => {
    const response = await tts(post({ text: "a", language: "hi-IN" }));
    const text = await response.text();
    expect(response.status).toBe(502);
    expect(text).not.toContain(SECRET);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(SECRET);
  });

  it("tell the user when a key is rejected", async () => {
    replies = [json({}, 403)];
    expect(await (await tts(post({ text: "a", language: "hi-IN" }))).json()).toMatchObject({ error: "KEY_REJECTED" });
  });

  it("return the extraction", async () => {
    replies = [json({ choices: [{ message: { content: JSON.stringify(EXTRACTED) } }] })];
    const response = await translateExtract(post({ text: "a", from: "hi-IN", to: "bn-IN", party: "seller", context: "" }));
    expect(await response.json()).toMatchObject({ intent: "offer" });
  });

  it("refuse removed languages", async () => {
    expect((await tts(post({ text: "a", language: "ta-IN" }))).status).toBe(400);
  });
});
