import { settingsHeaders, type ClientSettings } from "@/lib/client-settings";
import { HEADERS } from "@/lib/headers";

export class ApiError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

/** A little longer than the server's own provider timeout, so its clearer message wins. */
const TIMEOUT_MS = 10_000;
const NETWORK_MESSAGE = "Network issue, please try again.";

const SESSION_KEY = "vyapaar-setu.session";
let memorySession: string | null = null;

// crypto.randomUUID needs HTTPS; a judge may open the app over plain HTTP on a local network.
function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export { newId };

function sessionId(): string {
  try {
    const saved = sessionStorage.getItem(SESSION_KEY);
    if (saved) return saved;
    const created = newId();
    sessionStorage.setItem(SESSION_KEY, created);
    return created;
  } catch {
    return (memorySession ??= newId());
  }
}

export async function callApi<T>(
  path: "/api/stt" | "/api/translate-extract" | "/api/tts",
  body: FormData | object,
  { settings, turnId, signal }: { settings: ClientSettings; turnId: string; signal: AbortSignal },
): Promise<T> {
  const form = body instanceof FormData;
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), TIMEOUT_MS);
  const stop = () => timeout.abort();
  signal.addEventListener("abort", stop);
  if (signal.aborted) timeout.abort();
  try {
    const response = await fetch(path, {
      method: "POST",
      signal: timeout.signal,
      headers: {
        ...settingsHeaders(settings),
        [HEADERS.session]: sessionId(),
        [HEADERS.turn]: turnId,
        ...(form ? {} : { "Content-Type": "application/json" }),
      },
      body: form ? body : JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new ApiError(String(data?.error ?? "UNKNOWN"), String(data?.message ?? NETWORK_MESSAGE));
    return data as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("NETWORK", NETWORK_MESSAGE);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}
