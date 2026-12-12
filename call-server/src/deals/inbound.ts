// Each inbound WhatsApp message is handled once (demo safety, 12 Dec): providers retry a webhook
// they think failed, and a repeat must not answer a summary twice. Keyed by the provider's own
// message id: first in memory, then in Supabase (so a restart does not forget).

import type { Db } from "@/lib/finale/db";
import type { Log } from "../log.js";

export class InboundOnce {
  private readonly seen = new Set<string>();

  constructor(private readonly log: Log, private readonly limit = 5000) {}

  /** True the first time; false for a repeat. If the database cannot be asked, memory decides. */
  async claim(db: Db | null, provider: "twilio" | "meta", messageId: string): Promise<boolean> {
    const key = `${provider}:${messageId}`;
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    if (this.seen.size > this.limit) this.seen.delete(this.seen.values().next().value!);
    if (!db) return true;
    try {
      return await db.claimInbound(provider, messageId);
    } catch (error) {
      this.log.warn("inbound claim failed; memory only", { provider, error: String((error as Error).message ?? error) });
      return true;
    }
  }
}
