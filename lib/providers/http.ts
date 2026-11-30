import { Agent, fetch, FormData, type RequestInit, type Response } from "undici";

export type ProviderErrorCode = "KEY_REJECTED" | "RATE_LIMITED" | "TIMEOUT" | "BAD_RESPONSE" | "UNAVAILABLE";

/** Safe to log and to show: never carries a key, a URL or the provider's own text. */
export class ProviderError extends Error {
  constructor(readonly code: ProviderErrorCode, readonly status?: number) {
    super(code);
  }
}

export const PROVIDER_TIMEOUT_MS = 8000;

export function errorForStatus(status: number): ProviderError {
  if (status === 401 || status === 403) return new ProviderError("KEY_REJECTED", status);
  if (status === 429) return new ProviderError("RATE_LIMITED", status);
  return new ProviderError("UNAVAILABLE", status);
}

// Connections stay open between turns, which saves a handshake on every call, and one
// that will not open is abandoned early so there is still time to try again.
const agent = new Agent({ connect: { timeout: 2500 }, keepAliveTimeout: 20_000, keepAliveMaxTimeout: 60_000 });

/** Failures where the request never reached the service, so sending it again is safe. */
const NEVER_SENT = new Set(["UND_ERR_CONNECT_TIMEOUT", "ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ENETUNREACH", "EHOSTUNREACH"]);
const MAX_CONNECT_TRIES = 3;

async function send(url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(url, { ...init, redirect: "error", dispatcher: agent });
    } catch (error) {
      if (init.signal?.aborted) throw new ProviderError("TIMEOUT");
      const code = (error as { cause?: { code?: string } }).cause?.code;
      if (!code || !NEVER_SENT.has(code) || attempt === MAX_CONNECT_TRIES) throw new ProviderError("UNAVAILABLE");
    }
  }
}

async function readJson(response: Response, signal: AbortSignal): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new ProviderError(signal.aborted ? "TIMEOUT" : "BAD_RESPONSE");
  }
}

/** Which request shape worked last time, so later turns do not repeat a rejected one. */
const accepted = new Map<string, number>();

/**
 * Posts the first body. Models and API versions differ in which optional settings they
 * accept, so on a 400 or 422 the next, simpler body is tried, all within one timeout.
 */
export async function postWithFallback(
  id: string,
  url: string,
  headers: Record<string, string>,
  bodies: (object | FormData)[],
): Promise<unknown> {
  const signal = AbortSignal.timeout(PROVIDER_TIMEOUT_MS);
  let last = new ProviderError("UNAVAILABLE");
  for (let index = accepted.get(id) ?? 0; index < bodies.length; index++) {
    const body = bodies[index];
    const form = body instanceof FormData;
    const response = await send(url, {
      method: "POST",
      signal,
      headers: form ? headers : { ...headers, "Content-Type": "application/json" },
      body: form ? body : JSON.stringify(body),
    });
    if (response.ok) {
      accepted.set(id, index);
      return readJson(response, signal);
    }
    last = errorForStatus(response.status);
    if (response.status !== 400 && response.status !== 422) throw last;
    // Gemini reports a bad key as a 400; trying simpler bodies would not help.
    const text = await response.text().catch(() => "");
    if (text.includes("API_KEY_INVALID")) throw new ProviderError("KEY_REJECTED", response.status);
  }
  throw last;
}
