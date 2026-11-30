import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ClipLoader } from "./clip-loader";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** Downloads that finish only when told to. */
function setup() {
  const started: string[] = [];
  const pending = new Map<string, { ok: (url: string) => void; fail: (error: Error) => void }>();
  const loader = new ClipLoader({
    download: (file) => {
      started.push(file);
      return new Promise((ok, fail) => pending.set(file, { ok, fail }));
    },
  });
  const settle = async () => void (await vi.advanceTimersByTimeAsync(0));
  return {
    loader,
    started,
    finish: async (file: string) => {
      pending.get(file)!.ok(`url:${file}`);
      await settle();
    },
    fail: async (file: string) => {
      pending.get(file)!.fail(new Error("network"));
      await settle();
    },
  };
}

it("downloads two at a time, in order", async () => {
  const t = setup();
  t.loader.load(["a", "b", "c", "d"]);
  expect(t.started).toEqual(["a", "b"]);
  await t.finish("b");
  expect(t.started).toEqual(["a", "b", "c"]);
  await t.finish("a");
  expect(t.started).toEqual(["a", "b", "c", "d"]);
});

it("starts a clip that is needed now ahead of the queue, and only once", async () => {
  const t = setup();
  t.loader.load(["a", "b", "c", "d"]);
  const needed = t.loader.get("d");
  expect(t.loader.get("d")).toBe(needed);
  expect(t.started).toEqual(["a", "b", "d"]);
  await t.finish("d");
  expect(await needed).toBe("url:d");
  await t.finish("a");
  await t.finish("b");
  expect(t.started).toEqual(["a", "b", "d", "c"]);
});

it("does not download the same clip twice", async () => {
  const t = setup();
  t.loader.load(["a"]);
  await t.finish("a");
  t.loader.load(["a", "b"]);
  expect(await t.loader.get("a")).toBe("url:a");
  expect(t.started).toEqual(["a", "b"]);
});

it("tries three times, waiting a little longer each time", async () => {
  const t = setup();
  const outcome = t.loader.get("a").catch((error: Error) => error.message);
  await t.fail("a");
  await vi.advanceTimersByTimeAsync(800);
  await t.fail("a");
  await vi.advanceTimersByTimeAsync(800);
  expect(t.started).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(800);
  await t.fail("a");
  expect(await outcome).toBe("network");
  expect(t.started).toHaveLength(3);
});

it("a clip that failed in the background is tried afresh when it is needed", async () => {
  const t = setup();
  t.loader.load(["a", "b", "c"]);
  for (const wait of [800, 1600, 0]) {
    await t.fail("a");
    await vi.advanceTimersByTimeAsync(wait);
  }
  // One failure does not stop the rest.
  expect(t.started).toContain("c");
  const again = t.loader.get("a");
  await t.finish("a");
  expect(await again).toBe("url:a");
});
