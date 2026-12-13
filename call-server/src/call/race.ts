// Default + backup interpreter (SPEC-phone-calls 14.9). Since 12 Dec both are asked at once
// (backupAfterMs 0) and the first valid answer is used: on the M6.0 benchmark this took the
// slow turn (p90) from 5.5 s to about 4.3 s, for twice the model calls. With a delay set, the
// backup is asked only when the default is slow or fails. "Valid" = the prototype's LlmProvider returned it, which means it parsed and passed
// the number and script checks; an answer that fails them throws, and the race waits for the
// other. The trust layer is unchanged: the winner still goes through the deal engine.

import type { Extraction } from "@/lib/deal/types";
import type { LlmProviderName } from "@/lib/llm-providers";
import type { ExtractInput } from "@/lib/providers/types";
import { KeyNotSetError, setting } from "../config.js";
import type { Log } from "../log.js";
import type { Interpreter } from "./deal-desk.js";

export interface ModelChoice {
  provider: LlmProviderName;
  model: string;
  /** OpenAI-compatible hosts (Groq, Cerebras): their address and the setting that holds their key. */
  baseUrl?: string;
  keyName?: string;
}

/**
 * Fast hosts that speak OpenAI's API (12 Dec, for the latency work). Named explicitly in the
 * model setting, e.g. "groq:openai/gpt-oss-20b": a key is never sent to a host on a guess.
 */
export const COMPATIBLE: Record<string, { baseUrl: string; keyName: string }> = {
  groq: { baseUrl: "https://api.groq.com/openai/v1", keyName: "GROQ_API_KEY" },
  cerebras: { baseUrl: "https://api.cerebras.ai/v1", keyName: "CEREBRAS_API_KEY" },
};

export interface Answer {
  model: string;
  ms: number;
  /** The backup was started for this turn. */
  raced: boolean;
  /** Every model asked (for "Behind the call"). */
  models?: string[];
  /** The winner's answer as proposed, before our checks; and whether it had to be asked again. */
  proposal?: Extraction | null;
  retried?: boolean;
}

const KEY_FOR: Record<LlmProviderName, string> = { gemini: "GEMINI_API_KEY", anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY" };

/** "gemini-2.5-flash-lite" (Gemini), or "anthropic:claude-haiku-5-5", "openai:<model>", "groq:<model>", "cerebras:<model>". */
export function parseModel(spec: string): ModelChoice {
  const [first, ...rest] = spec.trim().split(":");
  if (rest.length > 0 && (first === "gemini" || first === "anthropic" || first === "openai")) return { provider: first, model: rest.join(":") };
  if (rest.length > 0 && COMPATIBLE[first]) return { provider: "openai", model: rest.join(":"), ...COMPATIBLE[first] };
  return { provider: "gemini", model: spec.trim() };
}

/** Each model with the key of its own provider; a missing key is named, never guessed. */
export function modelsFromEnv(env: NodeJS.ProcessEnv): { primary: ModelChoice & { apiKey: string }; backup: (ModelChoice & { apiKey: string }) | null } {
  const withKey = (choice: ModelChoice) => {
    const keyName = choice.keyName ?? KEY_FOR[choice.provider];
    const apiKey = setting(keyName, env);
    if (!apiKey) throw new KeyNotSetError([keyName]);
    return { ...choice, apiKey };
  };
  const primary = withKey(parseModel(setting("INTERPRETER_MODEL", env) ?? setting("GEMINI_MODEL", env) ?? "gemini-3.5-flash-lite"));
  const backupSpec = setting("INTERPRETER_BACKUP_MODEL", env);
  return { primary, backup: backupSpec ? withKey(parseModel(backupSpec)) : null };
}

/** INTERPRETER_BACKUP_AFTER_MS: unset or 0 = both at once; otherwise the delay in ms. Never NaN. */
export function backupAfterMs(value: string | undefined): number {
  const ms = Number(value ?? 0);
  return Number.isFinite(ms) && ms > 0 ? Math.round(ms) : 0;
}

export class RacingInterpreter implements Interpreter {
  private last: Answer | null = null;

  constructor(
    private readonly primary: { name: string; interpreter: Interpreter },
    private readonly backup: { name: string; interpreter: Interpreter } | null,
    private readonly log: Log,
    private readonly backupAfterMs = 0,
  ) {}

  /** Which model answered the last turn, and how fast. */
  lastAnswer(): Answer | null {
    return this.last;
  }

  extract(input: ExtractInput): Promise<Extraction> {
    const began = Date.now();
    return new Promise<Extraction>((resolve, reject) => {
      let settled = false;
      let running = 0;
      let backupStarted = false;
      let lastError: unknown = new Error("NO_ANSWER");
      // 0: no timer; the backup is asked right after the default, below.
      const timer = this.backupAfterMs > 0 ? setTimeout(() => startBackup("slow"), this.backupAfterMs) : undefined;

      const run = (contender: { name: string; interpreter: Interpreter }) => {
        running++;
        contender.interpreter.extract(input).then(
          (answer) => {
            running--;
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            const notes = contender.interpreter as { lastProposal?: Extraction | null; lastRetried?: boolean };
            this.last = {
              model: contender.name,
              ms: Date.now() - began,
              raced: backupStarted,
              models: [this.primary.name, ...(backupStarted && this.backup ? [this.backup.name] : [])],
              proposal: notes.lastProposal ?? null,
              retried: notes.lastRetried ?? false,
            };
            resolve(answer);
          },
          (error: unknown) => {
            running--;
            lastError = error;
            if (settled) return;
            this.log.warn("interpreter model failed", { model: contender.name, error: String((error as Error).message ?? error) });
            // The default failing is a reason to ask the backup now, not to wait.
            if (contender === this.primary && this.backup && !backupStarted) startBackup("error");
            else if (running === 0) {
              settled = true;
              clearTimeout(timer);
              reject(lastError);
            }
          },
        );
      };

      const startBackup = (why: "slow" | "error" | "both") => {
        if (settled || backupStarted || !this.backup) return;
        backupStarted = true;
        if (why !== "both") this.log.info("interpreter backup started", { why, afterMs: Date.now() - began, model: this.backup.name });
        run(this.backup);
      };

      run(this.primary);
      if (this.backupAfterMs <= 0) startBackup("both");
    });
  }
}
