// Per-turn stage timings, in ms from the moment the speaker stopped talking.

export type Stage = "sttSpeechEnd" | "transcript" | "translation" | "ttsFirstAudio" | "firstAudioSent";
export type TurnTiming = Partial<Record<Stage, number>>;

export class TurnTimer {
  private startedAt: number | null = null;
  private stages: TurnTiming = {};
  /** Marks that arrive before the turn starts (e.g. Sarvam's speech-end event) are kept with their time. */
  private early: [Stage, number][] = [];

  constructor(private readonly now: () => number = Date.now) {}

  start(at: number): void {
    this.startedAt = at;
    this.stages = {};
    for (const [stage, time] of this.early) if (time >= at) this.stages[stage] = time - at;
    this.early = [];
  }

  mark(stage: Stage, options: { once?: boolean } = {}): void {
    const time = this.now();
    if (this.startedAt === null) {
      this.early.push([stage, time]);
      return;
    }
    if (options.once && stage in this.stages) return;
    this.stages[stage] = time - this.startedAt;
  }

  /** The current turn's stages so far, without ending it. */
  peek(): TurnTiming {
    return { ...this.stages };
  }

  /** Ends the turn; null if none was started. */
  finish(): TurnTiming | null {
    if (this.startedAt === null) return null;
    const result = this.stages;
    this.startedAt = null;
    this.stages = {};
    return result;
  }

  static summary(timings: TurnTiming[]): Record<string, number> {
    const out: Record<string, number> = { turns: timings.length };
    for (const stage of ["sttSpeechEnd", "transcript", "ttsFirstAudio", "firstAudioSent"] as Stage[]) {
      const values = timings.map((t) => t[stage]).filter((v): v is number => v !== undefined).sort((a, b) => a - b);
      if (values.length === 0) continue;
      out[`${stage}_avg`] = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
      out[`${stage}_max`] = values[values.length - 1];
    }
    return out;
  }
}
