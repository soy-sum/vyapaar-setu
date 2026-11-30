import type { Party } from "@/lib/deal/types";

export interface TurnTiming {
  id: string;
  party: Party;
  at: number;
  sttMs: number | null;
  llmMs: number | null;
  ttsMs: number | null;
  /** Release of the button to the first sound. */
  firstAudioMs: number | null;
  note: string;
}

export const P50_TARGET_MS = 2500;
export const P90_TARGET_MS = 4000;

/** Nearest-rank percentile. */
export function percentile(values: number[], rank: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((rank / 100) * sorted.length) - 1)];
}
