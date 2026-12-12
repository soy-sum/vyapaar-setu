// Keeping the connection to the interpreter's API open between turns (12 Dec). Node's fetch
// closes an idle connection after about 4 s, so a turn after a pause paid for a new secure
// connection (roughly 0.1–0.3 s). Here idle connections stay open for a minute, and the
// connection is opened while the phones ring, so the first turn does not pay for it either.

import { Agent, setGlobalDispatcher } from "undici";
import type { ModelChoice } from "./call/race.js";
import type { Log } from "./log.js";

export function keepConnectionsOpen(): void {
  setGlobalDispatcher(new Agent({ keepAliveTimeout: 60_000, keepAliveMaxTimeout: 300_000, connections: 16 }));
}

const ORIGIN: Record<ModelChoice["provider"], string> = {
  gemini: "https://generativelanguage.googleapis.com",
  openai: "https://api.openai.com",
  anthropic: "https://api.anthropic.com",
};

/**
 * Opens a connection to each model's API ahead of the first turn. Any answer (even 404) means the
 * connection is up; it carries no key and asks for nothing. Never throws.
 */
export function warmUp(models: ModelChoice[], log: Log): void {
  const origins = new Set(models.map((m) => (m.baseUrl ? new URL(m.baseUrl).origin : ORIGIN[m.provider])));
  for (const origin of origins) {
    const began = Date.now();
    fetch(`${origin}/`, { method: "HEAD", signal: AbortSignal.timeout(5_000) })
      .then((response) => response.body?.cancel())
      .then(() => log.info("interpreter connection ready", { origin, ms: Date.now() - began }))
      .catch(() => log.warn("interpreter warm-up failed", { origin }));
  }
}
