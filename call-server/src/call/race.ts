// Default + backup interpreter (SPEC-phone-calls 14.9). The default model is asked first; if it
// has not answered after 2.5 s (or fails), the backup is asked too, and the first valid answer
// is used. "Valid" = the prototype's LlmProvider returned it, which means it parsed and passed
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
}

export interface Answer {
  model: string;
  ms: number;
  /** The backup was started for this turn. */
  raced: boolean;
}

const KEY_FOR: Record<LlmProviderName, string> = { gemini: "GEMINI_API_KEY", anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY" };

/** "gemini-2.5-flash-lite" (Gemini), or "anthropic:claude-haiku-5-5", "openai:<model>". */
export function parseModel(spec: string): ModelChoice {
  const [first, ...rest] = spec.trim().split(":");
  if (rest.length > 0 && (first === "gemini" || first === "anthropic" || first === "openai")) return { provider: first, model: rest.join(":") };
  return { provider: "gemini", model: spec.trim() };
}

/** Each model with the key of its own provider; a missing key is named, never guessed. */
export function modelsFromEnv(env: NodeJS.ProcessEnv): { primary: ModelChoice & { apiKey: string }; backup: (ModelChoice & { apiKey: string }) | null } {
  const withKey = (choice: ModelChoice) => {
    const apiKey = setting(KEY_FOR[choice.provider], env);
    if (!apiKey) throw new KeyNotSetError([KEY_FOR[choice.provider]]);
    return { ...choice, apiKey };
  };
  const primary = withKey(parseModel(setting("INTERPRETER_MODEL", env) ?? setting("GEMINI_MODEL", env) ?? "gemini-3.5-flash-lite"));
  const backupSpec = setting("INTERPRETER_BACKUP_MODEL", env);
  return { primary, backup: backupSpec ? withKey(parseModel(backupSpec)) : null };
}

export class RacingInterpreter implements Interpreter {
  private last: Answer | null = null;

  constructor(
    private readonly primary: { name: string; interpreter: Interpreter },
    private readonly backup: { name: string; interpreter: Interpreter } | null,
    private readonly log: Log,
    private readonly backupAfterMs = 2500,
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
      const timer = setTimeout(() => startBackup("slow"), this.backupAfterMs);

      const run = (contender: { name: string; interpreter: Interpreter }) => {
        running++;
        contender.interpreter.extract(input).then(
          (answer) => {
            running--;
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            this.last = { model: contender.name, ms: Date.now() - began, raced: backupStarted };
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

      const startBackup = (why: "slow" | "error") => {
        if (settled || backupStarted || !this.backup) return;
        backupStarted = true;
        this.log.info("interpreter backup started", { why, afterMs: Date.now() - began, model: this.backup.name });
        run(this.backup);
      };

      run(this.primary);
    });
  }
}
