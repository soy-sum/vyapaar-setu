interface Options {
  /** Downloads one file and returns something playable. */
  download: (file: string) => Promise<string>;
  /** Background downloads at once, so the next lines are not slowed by later ones. */
  parallel?: number;
  tries?: number;
  retryDelayMs?: number;
}

/**
 * Downloads clips a few at a time, in the order asked for, trying again when one fails.
 * A clip that is needed now starts at once, whatever else is waiting.
 */
export class ClipLoader {
  private readonly clips = new Map<string, Promise<string>>();
  private queue: string[] = [];
  private active = 0;
  private readonly parallel: number;
  private readonly tries: number;
  private readonly retryDelayMs: number;

  constructor(private readonly options: Options) {
    this.parallel = options.parallel ?? 2;
    this.tries = options.tries ?? 3;
    this.retryDelayMs = options.retryDelayMs ?? 800;
  }

  /** Queues files for later, skipping any already loaded or waiting. */
  load(files: string[]) {
    for (const file of files) {
      if (!this.clips.has(file) && !this.queue.includes(file)) this.queue.push(file);
    }
    this.fill();
  }

  /** The clip, as soon as it can be had. A clip that failed before is tried afresh. */
  get(file: string): Promise<string> {
    this.queue = this.queue.filter((entry) => entry !== file);
    return this.clips.get(file) ?? this.start(file);
  }

  private fill() {
    while (this.active < this.parallel) {
      const file = this.queue.shift();
      if (!file) return;
      // A background failure is silent: the clip is tried again when it is needed.
      this.start(file).catch(() => {});
    }
  }

  private start(file: string): Promise<string> {
    this.active++;
    const clip = this.attempt(file, 1);
    this.clips.set(file, clip);
    const finish = () => {
      this.active--;
      this.fill();
    };
    clip.then(finish, () => {
      this.clips.delete(file);
      finish();
    });
    return clip;
  }

  private async attempt(file: string, count: number): Promise<string> {
    try {
      return await this.options.download(file);
    } catch (error) {
      if (count >= this.tries) throw error;
      await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs * count));
      return this.attempt(file, count + 1);
    }
  }
}
