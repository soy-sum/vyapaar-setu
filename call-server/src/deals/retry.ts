// Post-call sends (summary, bill, reminder) retry with backoff (demo safety, 12 Dec). Only a
// passing failure is tried again: the network, a timeout, a rate limit or the provider being
// down. A refusal (not joined the sandbox, a bad number) would fail the same way again.

import type { SendResult } from "../messaging/messenger.js";

export const RETRY_DELAYS_MS = [1000, 4000];

/** WA_SEND_503, TWILIO_429_20429, TWILIO_FAILED, WA_FAILED, fetch errors … */
export function worthRetrying(error: string): boolean {
  return /_5\d\d\b|_5\d\d_|_429|FAILED|TIMEOUT|aborted|fetch failed|ECONN|ETIMEDOUT/i.test(error);
}

export async function sendWithRetry(send: () => Promise<SendResult>, delays: number[] = RETRY_DELAYS_MS, wait = (ms: number) => new Promise((r) => setTimeout(r, ms))): Promise<SendResult> {
  let result = await send();
  for (const delay of delays) {
    if (result.ok || !worthRetrying(result.error)) return result;
    await wait(delay);
    result = await send();
  }
  return result;
}
