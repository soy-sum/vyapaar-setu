"use client";

// Browser side of the Setu screens: calls our own /api/setu routes only. The passcode, when
// the server asks for one, is kept in this browser's localStorage.

const PASSCODE_KEY = "vyapaar-setu.passcode";

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; error: string; message?: string; missing?: string[] };

export function savedPasscode(): string {
  try {
    return localStorage.getItem(PASSCODE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function savePasscode(passcode: string): void {
  try {
    localStorage.setItem(PASSCODE_KEY, passcode);
  } catch {
    // Private mode: it is asked again next time.
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<ApiResult<T>> {
  try {
    const response = await fetch(`/api/setu${path}`, {
      method: init.method ?? "GET",
      headers: { "Content-Type": "application/json", "x-setu-passcode": savedPasscode() },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
    const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (response.ok) return { ok: true, data: json as T };
    return {
      ok: false,
      status: response.status,
      error: String(json.error ?? "ERROR"),
      message: typeof json.message === "string" ? json.message : undefined,
      missing: Array.isArray(json.missing) ? (json.missing as string[]) : undefined,
    };
  } catch {
    return { ok: false, status: 0, error: "NETWORK", message: "Network issue, please try again." };
  }
}

/** One line for any failed request. */
export function problem(result: Extract<ApiResult<unknown>, { ok: false }>): string {
  if (result.error === "KEY_NOT_SET") return `Not set up yet: add ${result.missing?.join(", ") ?? "the settings"} to the server's environment.`;
  return result.message ?? "Something went wrong. Please try again.";
}

export const STATUS_TEXT: Record<string, string> = {
  dialing_seller: "Calling you",
  dialing_buyer: "Calling the buyer",
  opening: "Buyer consent",
  in_call: "In call",
  read_back: "Reading back terms",
  ending: "Ending",
  confirmed: "Confirmed",
  not_confirmed: "Not confirmed",
  ended: "Ended",
};

export const END_TEXT: Record<string, string> = {
  confirmed: "Both confirmed",
  seller_no_answer: "Couldn't reach you",
  buyer_no_answer: "Buyer didn't answer",
  buyer_busy: "Buyer was busy",
  buyer_declined: "Buyer declined the AI call",
  seller_hung_up: "You hung up",
  buyer_hung_up: "Buyer hung up",
  seller_dropped: "Your line dropped",
  buyer_dropped: "Buyer's line dropped",
};

export const isFinished = (status: string) => ["confirmed", "not_confirmed", "ended"].includes(status);
