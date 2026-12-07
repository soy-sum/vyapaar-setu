// Settings come from the environment (or call-server/.env). The server starts with none of
// them; a feature that needs one fails only when it is used, naming what is missing.

import { existsSync } from "node:fs";

export function loadEnvFile(path = ".env"): void {
  if (existsSync(path)) process.loadEnvFile(path);
}

/** Empty values and placeholders such as "your_key" count as not set. */
export function setting(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const value = env[name]?.trim();
  if (!value || value.startsWith("your_")) return undefined;
  return value;
}

export const EXOTEL_KEYS = ["EXOTEL_SID", "EXOTEL_API_KEY", "EXOTEL_API_TOKEN", "EXOTEL_SUBDOMAIN", "EXOPHONE", "EXOTEL_APP_ID", "PUBLIC_HOST", "WEBHOOK_SECRET"] as const;
export const SARVAM_KEYS = ["SARVAM_API_KEY"] as const;

export function missing(names: readonly string[], env: NodeJS.ProcessEnv = process.env): string[] {
  return names.filter((name) => setting(name, env) === undefined);
}

export class KeyNotSetError extends Error {
  constructor(readonly names: string[]) {
    super(`KEY_NOT_SET: ${names.join(", ")}`);
  }
}

export function requireSettings(names: readonly string[], env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const absent = missing(names, env);
  if (absent.length > 0) throw new KeyNotSetError(absent);
  return Object.fromEntries(names.map((name) => [name, setting(name, env)!]));
}

/** Phone numbers in logs show only their last 4 digits. */
export function maskPhone(phone: string | undefined | null): string {
  if (!phone) return "?";
  const digits = phone.replace(/\D/g, "");
  return digits.length <= 4 ? "****" : `…${digits.slice(-4)}`;
}

/** "abc.trycloudflare.com", "https://abc.trycloudflare.com/" → "abc.trycloudflare.com". */
export function hostOnly(host: string): string {
  return host.replace(/^[a-z]+:\/\//i, "").replace(/\/+$/, "");
}
