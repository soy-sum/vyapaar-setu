import { P50_TARGET_MS, P90_TARGET_MS, percentile, type TurnTiming } from "@/lib/call/latency";

const ms = (value: number | null) => (value === null ? "–" : `${Math.round(value)} ms`);

/** Opened from the status strip. Per-stage timing for each live turn. */
export function DebugPanel({ timings }: { timings: TurnTiming[] }) {
  const totals = timings.flatMap((timing) => timing.firstAudioMs ?? []);
  const p50 = percentile(totals, 50);
  const p90 = percentile(totals, 90);
  return (
    <section aria-label="Timing" className="border-t border-line bg-surface px-4 py-3 text-sm sm:px-6">
      <p className="font-semibold">
        Timing: p50 {ms(p50)} (target {P50_TARGET_MS} ms), p90 {ms(p90)} (target {P90_TARGET_MS} ms)
      </p>
      <div className="max-h-48 overflow-auto">
        <table className="mt-2 w-full text-left tabular-nums">
          <thead className="text-muted">
            <tr>
              {["Time", "Speaker", "Speech to text", "Translate", "Voice", "Release to sound", "Result"].map((heading) => (
                <th key={heading} scope="col" className="py-1 pr-4 font-normal">{heading}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {timings.toReversed().map((timing) => (
              <tr key={timing.id} className="border-t border-line-soft">
                <td className="py-1 pr-4">{new Date(timing.at).toLocaleTimeString("en-GB")}</td>
                <td className="pr-4">{timing.party}</td>
                <td className="pr-4">{ms(timing.sttMs)}</td>
                <td className="pr-4">{ms(timing.llmMs)}</td>
                <td className="pr-4">{ms(timing.ttsMs)}</td>
                <td className="pr-4 font-semibold">{ms(timing.firstAudioMs)}</td>
                <td>{timing.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
