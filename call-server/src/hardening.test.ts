// Demo-safety hardening (12 Dec): stale turns, one Confirm per read-back, each inbound message
// once, retries for post-call sends, live-call count and graceful shutdown.
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { Extraction } from "@/lib/deal/types";
import type { Db } from "@/lib/finale/db";
import type { ExtractInput } from "@/lib/providers/types";
import { DealDesk, StaleTurnError, type Interpreter } from "./call/deal-desk.js";
import { InboundOnce } from "./deals/inbound.js";
import { sendWithRetry, worthRetrying } from "./deals/retry.js";
import { silentLog } from "./log.js";
import { createCallServer } from "./server.js";

const NO_TERMS = { credit_days: null, freight_paid_by: null, delivery_days: null, gst: null, payment_terms: null, delivery_place: null };
const ext = (over: Partial<Extraction>): Extraction => ({
  transcript_clean: "", translation: "T", translation_english: "", intent: "offer", items: [], terms: NO_TERMS, llm_confidence: 0.95, notes: "", numbers: "checked", ...over,
});
const OFFER = ext({ items: [{ product_code: "E6013", size_mm: 2.5, quantity: 50, quantity_unit: "box", price: 1480, price_unit: "per_box", raw_number_text: "" }] });

/** Answers each text after its own delay. */
function slowInterpreter(delays: Record<string, number>): Interpreter {
  return { extract: (input: ExtractInput) => new Promise((resolve) => setTimeout(() => resolve({ ...OFFER, transcript_clean: input.text }), delays[input.text] ?? 1)) };
}

describe("results for superseded or answered turns are dropped", () => {
  it("a late answer for an older turn never changes the deal", async () => {
    const desk = new DealDesk({ seller: "hi-IN", buyer: "bn-IN" }, slowInterpreter({ old: 60, "new": 5 }));
    const late = desk.handle("seller", "old", undefined, undefined, undefined, 1);
    const fresh = await desk.handle("seller", "new", undefined, undefined, undefined, 2);
    expect(fresh.outputs.length).toBeGreaterThan(0);
    await expect(late).rejects.toBeInstanceOf(StaleTurnError);
    expect(desk.record.filter((r) => r.speaker === "seller").map((r) => r.original)).toEqual(["new"]);
  });

  it("the same turn is applied once; a turn whose time ran out is dropped", async () => {
    const desk = new DealDesk({ seller: "hi-IN", buyer: "bn-IN" }, slowInterpreter({}));
    await desk.handle("seller", "a", undefined, undefined, undefined, 3);
    await expect(desk.handle("seller", "a", undefined, undefined, undefined, 3)).rejects.toBeInstanceOf(StaleTurnError);
    const controller = new AbortController();
    const slow = new DealDesk({ seller: "hi-IN", buyer: "bn-IN" }, slowInterpreter({ b: 40 }));
    const pending = slow.handle("seller", "b", undefined, controller.signal, undefined, 4);
    controller.abort(new Error("TIMEOUT"));
    await expect(pending).rejects.toThrow();
    expect(slow.deal.lines).toEqual([]);
  });
});

describe("inbound messages are handled once", () => {
  it("a repeat id is refused, in memory and through the database", async () => {
    const once = new InboundOnce(silentLog);
    expect(await once.claim(null, "twilio", "SM1")).toBe(true);
    expect(await once.claim(null, "twilio", "SM1")).toBe(false);
    expect(await once.claim(null, "meta", "SM1")).toBe(true);
    const seenElsewhere = { claimInbound: async () => false } as unknown as Db;
    expect(await new InboundOnce(silentLog).claim(seenElsewhere, "twilio", "SM2")).toBe(false);
    const broken = { claimInbound: async () => { throw new Error("down"); } } as unknown as Db;
    expect(await new InboundOnce(silentLog).claim(broken, "twilio", "SM3")).toBe(true);
  });
});

describe("post-call sends retry with backoff", () => {
  it("retries a passing failure, not a refusal", async () => {
    const results = [{ ok: false as const, error: "TWILIO_503" }, { ok: false as const, error: "TWILIO_FAILED" }, { ok: true as const, messageId: "SM9" }];
    let calls = 0;
    const waits: number[] = [];
    const result = await sendWithRetry(async () => results[calls++], [10, 20], async (ms) => { waits.push(ms); });
    expect([result, calls, waits]).toEqual([{ ok: true, messageId: "SM9" }, 3, [10, 20]]);
    let refused = 0;
    expect(await sendWithRetry(async () => { refused++; return { ok: false, error: "TWILIO_400_63015" }; }, [1, 1], async () => {})).toEqual({ ok: false, error: "TWILIO_400_63015" });
    expect(refused).toBe(1);
    expect([worthRetrying("WA_SEND_500_131000"), worthRetrying("TWILIO_429_20429"), worthRetrying("WA_SEND_400_131047")]).toEqual([true, true, false]);
  });
});

describe("live calls and graceful shutdown", () => {
  const running: { close(): void }[] = [];
  afterEach(() => running.splice(0).forEach((s) => s.close()));

  it("health counts live calls; draining refuses new calls and finishes when none are live", async () => {
    const { server, drain } = createCallServer(silentLog, { WEBHOOK_SECRET: "tok" }, undefined, { db: null, whatsapp: null });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    running.push(server);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    expect(await (await fetch(`${base}/health`)).json()).toMatchObject({ ok: true, draining: false, liveCalls: 0 });
    expect(await drain(1000)).toBe(true);
    expect(await (await fetch(`${base}/health`)).json()).toMatchObject({ ok: false, draining: true, liveCalls: 0 });
    const start = await fetch(`${base}/calls/start`, { method: "POST", headers: { "x-webhook-secret": "tok" }, body: "{}" });
    expect([start.status, await start.json()]).toEqual([503, { error: "DRAINING" }]);
  });
});
