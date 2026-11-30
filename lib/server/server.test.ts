import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as health } from "@/app/api/health/route";
import { HEADERS } from "@/lib/headers";
import { checkTurnLimit } from "./http";
import { resolveKeys } from "./keys";
import { newSessionCookie, readSession, turnOwner } from "./session";
import { maxTurns, takeTurn } from "./turn-limit";

const ENV = ["SARVAM_API_KEY", "LLM_PROVIDER", "LLM_API_KEY", "LLM_MODEL", "MAX_TURNS_PER_SESSION"];
beforeEach(() => ENV.forEach((name) => vi.stubEnv(name, "")));
afterEach(() => vi.unstubAllEnvs());

const own = (values: Record<string, string>) => new Headers(values);
const llm = (key: string, provider = "", model = "") =>
  resolveKeys(own({ [HEADERS.llmKey]: key, [HEADERS.llmProvider]: provider, [HEADERS.llmModel]: model })).llm;
const session = () => crypto.randomUUID().replaceAll("-", "");

it("uses the header names in the spec", () => {
  expect(HEADERS).toMatchObject({ sarvamKey: "x-sarvam-key", llmKey: "x-llm-key", llmModel: "x-llm-model" });
});

describe("keys", () => {
  it("prefers the server's keys", () => {
    vi.stubEnv("SARVAM_API_KEY", "server");
    expect(resolveKeys(own({ [HEADERS.sarvamKey]: "mine" })).sarvam).toBe("server");
    vi.stubEnv("SARVAM_API_KEY", "");
    expect(resolveKeys(own({ [HEADERS.sarvamKey]: " mine " })).sarvam).toBe("mine");
  });

  it("never mixes one source's key with the other's provider", () => {
    vi.stubEnv("LLM_PROVIDER", "openai");
    vi.stubEnv("LLM_MODEL", "m");
    expect(llm("AIza-mine", "gemini", "g")).toEqual({ provider: "gemini", apiKey: "AIza-mine", model: "g" });
  });

  it.each([
    ["AIzaX", "gemini"], ["AQ.X", "gemini"], ["sk-ant-x", "anthropic"], ["sk-x", "openai"],
  ])("knows whose key %s is", (key, provider) => {
    expect(llm(key, "", "m")).toEqual({ provider, apiKey: key, model: "m" });
  });

  it("does not guess", () => {
    expect(llm("mystery", "", "m")).toBeNull();
    expect(llm("AIzaX", "gemnii", "m")).toBeNull();
    expect(llm("sk-x", "openai")).toBeNull();
  });

  it("needs only the key for Gemini", () => {
    expect(llm("AIzaX")?.model).toBe("gemini-3.5-flash-lite");
  });

  it("ignores untouched placeholders", () => {
    vi.stubEnv("SARVAM_API_KEY", "your_sarvam_api_key");
    vi.stubEnv("LLM_API_KEY", "your_llm_api_key");
    vi.stubEnv("LLM_PROVIDER", "your_llm_provider");
    expect(resolveKeys(own({}))).toEqual({ sarvam: null, llm: null });
  });
});

describe("/api/health", () => {
  const get = async (headers: Record<string, string> = {}) => {
    const response = await health(new Request("http://localhost/api/health", { headers }));
    return { body: await response.json(), text: JSON.stringify([...response.headers]), cookie: response.headers.get("set-cookie") };
  };

  it("has the spec's shape with no keys", async () => {
    expect((await get()).body).toMatchObject({ sarvam: false, llm: false, mode: "no_key", maxTurns: 40 });
  });

  it("reports keys without returning them", async () => {
    vi.stubEnv("SARVAM_API_KEY", "secret-one");
    const result = await get({ [HEADERS.llmKey]: "AIza-secret-two" });
    expect(result.body).toMatchObject({ sarvam: true, llm: true, mode: "live", server: { sarvam: true, llm: false } });
    expect(JSON.stringify(result)).not.toMatch(/secret/);
  });

  it("gives a private session cookie once", async () => {
    const { cookie } = await get();
    expect(cookie).toMatch(/^vs_session=[0-9a-f]{32}; Path=\/api; HttpOnly; SameSite=Lax$/);
    expect((await get({ cookie: cookie!.split(";")[0] })).cookie).toBeNull();
    expect(newSessionCookie(new Request("http://x/", { headers: { "x-forwarded-proto": "https" } }))).toContain("; Secure");
  });
});

describe("turn limit", () => {
  const call = (headers: Record<string, string>) => checkTurnLimit(new Headers(headers));

  it("follows the cookie, and counts calls with one turn id once", async () => {
    vi.stubEnv("MAX_TURNS_PER_SESSION", "2");
    const cookie = `other=1; vs_session=${session()}`;
    expect(call({ cookie, [HEADERS.turn]: "a" })).toBeNull();
    expect(call({ cookie, [HEADERS.turn]: "a" })).toBeNull();
    expect(call({ cookie, [HEADERS.turn]: "b" })).toBeNull();
    const refused = call({ cookie, [HEADERS.turn]: "c" });
    expect(refused?.status).toBe(429);
    expect(await refused?.json()).toMatchObject({ error: "TURN_LIMIT_REACHED" });
    expect(call({ cookie: `vs_session=${session()}`, [HEADERS.turn]: "c" })).toBeNull();
  });

  it("cannot be escaped by dropping or inventing a cookie", () => {
    vi.stubEnv("MAX_TURNS_PER_SESSION", "1");
    const from = { "x-forwarded-for": "203.0.113.9, 10.0.0.1" };
    expect(call({ ...from, [HEADERS.turn]: "a" })).toBeNull();
    expect(call({ ...from, [HEADERS.turn]: "b" })?.status).toBe(429);
    expect(call({ ...from, cookie: "vs_session=anything", [HEADERS.turn]: "c" })?.status).toBe(429);
    expect(turnOwner(new Headers(from))).toBe("address:203.0.113.9");
    expect(readSession(new Headers({ cookie: "vs_session=../x" }))).toBeNull();
  });

  it("refuses calls from other websites", () => {
    expect(call({ "sec-fetch-site": "cross-site" })?.status).toBe(403);
    expect(call({ "sec-fetch-site": "same-origin", cookie: `vs_session=${session()}` })).toBeNull();
  });

  it.each([["", 40], ["abc", 40], ["0", 40], ["-3", 40], ["2.5", 40], ["12", 12]])("reads MAX_TURNS_PER_SESSION=%s as %d", (value, turns) => {
    vi.stubEnv("MAX_TURNS_PER_SESSION", value);
    expect(maxTurns()).toBe(turns);
  });

  it("caps the calls one turn can make", () => {
    const id = session();
    const allowed = Array.from({ length: 30 }, () => takeTurn(id, "same")).filter(Boolean).length;
    expect(allowed).toBe(14);
  });

  it("forgets a session after six hours", () => {
    vi.stubEnv("MAX_TURNS_PER_SESSION", "1");
    const id = session();
    expect(takeTurn(id, "a", 0)).toBe(true);
    expect(takeTurn(id, "b", 1000)).toBe(false);
    expect(takeTurn(id, "b", 7 * 60 * 60 * 1000)).toBe(true);
  });
});

describe("turn limit fairness", () => {
  it("does not limit people using their own keys, but still refuses other websites", () => {
    vi.stubEnv("MAX_TURNS_PER_SESSION", "1");
    const cookie = `vs_session=${session()}`;
    for (const turn of ["a", "b", "c"]) expect(checkTurnLimit(new Headers({ cookie, [HEADERS.turn]: turn }), true)).toBeNull();
    expect(checkTurnLimit(new Headers({ "sec-fetch-site": "cross-site" }), true)?.status).toBe(403);
  });

  it("lifts six hours after the last allowed call, even if someone keeps trying", () => {
    vi.stubEnv("MAX_TURNS_PER_SESSION", "1");
    const id = session();
    const hour = 60 * 60 * 1000;
    expect(takeTurn(id, "a", 0)).toBe(true);
    for (let now = hour; now <= 6 * hour; now += hour) expect(takeTurn(id, "b", now)).toBe(false);
    expect(takeTurn(id, "b", 6 * hour + 1)).toBe(true);
  });
});
