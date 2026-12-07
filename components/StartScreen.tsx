import { VIEWERS, type Viewer } from "@/lib/demo-login";
import type { Party } from "@/lib/deal/types";
import { LANGUAGES, type LanguageCode } from "@/lib/languages";
import { PEOPLE } from "@/lib/people";
import Link from "next/link";
import { Avatar, PRIMARY } from "./Icons";

interface Props {
  languages: Record<Party, LanguageCode>;
  onLanguage: (party: Party, language: LanguageCode) => void;
  /** Why live calls are not ready, if they are not. */
  message: string | null;
  notice: string | null;
  /** With no keys the sample deal is the way in, so it comes first. */
  sampleFirst: boolean;
  viewer: Viewer;
  onViewer: (viewer: Viewer) => void;
  onStartLive: () => void;
  onStartSample: () => void;
}

const OUTLINE = "min-h-11 rounded-[10px] border border-seller bg-surface px-5 py-2.5 font-semibold text-seller hover:bg-seller-tint";

const STEPS = [
  ["Hold to speak", "Space for the seller, Enter for the buyer."],
  ["Setu interprets and checks", "Asks when a unit or number is unclear. Never guesses."],
  ["Both confirm, deal writes itself", "The seller sends it, the buyer accepts, each in their own language."],
] as const;

export function StartScreen({ languages, onLanguage, message, notice, sampleFirst, viewer, onViewer, onStartLive, onStartSample }: Props) {
  return (
    <main className="mx-auto w-full max-w-[880px] flex-1 px-5 py-12 sm:py-16">
      <h2 className="font-display text-[40px] leading-[1.05] font-bold tracking-tight sm:text-[56px]">
        Two languages. One deal.<br />No middleman.
      </h2>
      <p className="mt-5 max-w-[60ch] text-base leading-normal text-muted">
        A Ludhiana maker and a Kolkata distributor negotiate by voice, each in their own language. Setu interprets every turn, catches what causes disputes, and writes the quotation.
      </p>

      <div className="mt-8 flex flex-wrap gap-3">
        <button type="button" onClick={onStartLive} className={sampleFirst ? OUTLINE : PRIMARY}>Start live call</button>
        <button type="button" onClick={onStartSample} className={sampleFirst ? `${PRIMARY} order-first` : OUTLINE}>
          Try the sample deal <span className="font-normal">· no key needed</span>
        </button>
      </div>
      <p className="mt-3 text-sm">
        <Link href="/setu" className="font-semibold text-seller underline">Real phone calls →</Link>
        <span className="text-muted"> Setu rings both phones and relays the deal (needs the call server).</span>
      </p>
      <div role="status" className="mt-4 max-w-[60ch] text-sm text-muted">
        {message && <p>{message}</p>}
        {notice && <p className="mt-2 rounded-[10px] border border-line bg-neutral px-4 py-2 font-medium text-ink">{notice}</p>}
      </div>

      <fieldset className="mt-8">
        <legend className="text-[13px] text-muted">Demo login · no password. After the call, each login sees only its own quotation inbox.</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {VIEWERS.map((entry) => (
            <button
              key={entry.viewer}
              type="button"
              aria-pressed={viewer === entry.viewer}
              onClick={() => onViewer(entry.viewer)}
              className={`min-h-11 rounded-full border px-4 text-sm font-medium ${viewer === entry.viewer ? "border-ink bg-ink text-white" : "border-line bg-surface text-ink hover:bg-surface-2"}`}
            >
              {entry.viewer === "both" ? entry.label : `Continue as ${entry.label}`}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {(["seller", "buyer"] as const).map((party) => {
          const person = PEOPLE[party];
          return (
            <section key={party} className="rounded-2xl border border-line bg-surface p-5">
              <div className="flex items-center gap-3">
                <Avatar party={party} initial={person.initial} />
                <div>
                  <p className="text-[13px] text-muted">{person.role} · {party === "seller" ? "left" : "right"} side</p>
                  <h3 className="font-display text-lg font-semibold">{person.business} · {person.city}</h3>
                </div>
              </div>
              <label className="mt-4 block text-[13px] text-muted">
                Speaks
                <select
                  value={languages[party]}
                  aria-label={`${person.role} language`}
                  onChange={(event) => onLanguage(party, event.target.value as LanguageCode)}
                  className="mt-1 min-h-11 w-full rounded-[10px] border border-line bg-surface px-3 text-base text-ink"
                >
                  {LANGUAGES.map(({ code, name, native }) => (
                    <option key={code} value={code}>{name === native ? name : `${native} · ${name}`}</option>
                  ))}
                </select>
              </label>
            </section>
          );
        })}
      </div>

      <ol className="mt-10 grid gap-6 sm:grid-cols-3">
        {STEPS.map(([title, text], index) => (
          <li key={title} className="flex gap-3">
            <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-semibold text-white">{index + 1}</span>
            <div>
              <h3 className="font-semibold">{title}</h3>
              <p className="text-sm text-muted">{text}</p>
            </div>
          </li>
        ))}
      </ol>

      <p className="mt-10 text-[13px] text-muted">
        Works in {[...LANGUAGES].sort((a, b) => Number(a.code === "en-IN") - Number(b.code === "en-IN")).map(({ native }) => native).join(" · ")}
      </p>
    </main>
  );
}
