import { ApiError } from "./api";

export type FailureKind =
  /** Worth sending the same recording again. */
  | "retry"
  /** Trying again cannot help until the key is fixed. */
  | "key"
  | "limit"
  /** A bug on our side: say so, offer nothing that will fail the same way. */
  | "other";

export interface Failure {
  kind: FailureKind;
  code: string;
  message: string;
}

const RETRYABLE = new Set(["NETWORK", "TIMEOUT", "UNAVAILABLE", "RATE_LIMITED", "BAD_RESPONSE"]);

export function describeFailure(error: unknown): Failure {
  if (!(error instanceof ApiError)) return { kind: "other", code: "UNKNOWN", message: "Something went wrong. Please try again." };
  const { code, message } = error;
  if (code === "TURN_LIMIT_REACHED") return { kind: "limit", code, message };
  if (code === "KEY_NOT_SET") {
    return { kind: "key", code, message: "Live voice needs an API key. Add it in Settings, or try the sample deal." };
  }
  if (code === "KEY_REJECTED") return { kind: "key", code, message };
  if (RETRYABLE.has(code)) return { kind: "retry", code, message };
  return { kind: "other", code, message };
}
