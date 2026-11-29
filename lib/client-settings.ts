import { HEADERS } from "./headers";

export interface ClientSettings {
  sarvamKey: string;
  llmProvider: string;
  llmKey: string;
  llmModel: string;
}

export const EMPTY_SETTINGS: ClientSettings = { sarvamKey: "", llmProvider: "", llmKey: "", llmModel: "" };

const STORAGE_KEY = "vyapaar-setu.settings";

// Storage can be blocked (private windows); the app must still work without it.
export function loadSettings(): ClientSettings {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    const result = { ...EMPTY_SETTINGS };
    if (saved && typeof saved === "object") {
      for (const name of Object.keys(result) as (keyof ClientSettings)[]) {
        const value = (saved as Record<string, unknown>)[name];
        if (typeof value === "string") result[name] = value;
      }
    }
    return result;
  } catch {
    return { ...EMPTY_SETTINGS };
  }
}

/** Returns false when the browser refused to store the settings. */
export function saveSettings(settings: ClientSettings): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

/** Headers for calls to our own API routes only. Never send these anywhere else. */
export function settingsHeaders(settings: ClientSettings): Record<string, string> {
  const pairs: [string, string][] = [
    [HEADERS.sarvamKey, settings.sarvamKey],
    [HEADERS.llmProvider, settings.llmProvider],
    [HEADERS.llmKey, settings.llmKey],
    [HEADERS.llmModel, settings.llmModel],
  ];
  // fetch() throws on non-ASCII header values, so drop anything a stray paste added.
  return Object.fromEntries(
    pairs.map(([name, value]) => [name, value.replace(/[^\x21-\x7e]/g, "")]).filter(([, value]) => value),
  );
}
