"use client";

// Sign in (SPEC-phone-calls 14.8): language first, then phone, then the code. Nothing else.
// The few words on this screen follow the chosen language; Punjabi, Marathi and Kannada need
// native-speaker review like the rest of the app.

import Link from "next/link";
import { useState } from "react";
import { api, problem } from "@/lib/finale/client";
import { LANGUAGES, type LanguageCode } from "@/lib/languages";
import { PRIMARY, SECONDARY } from "../Icons";
import { CARD, ErrorLine, INPUT, LABEL } from "./SetuShell";

const WORDS: Record<LanguageCode, { phone: string; send: string; code: string; sentTo: string; signIn: string; again: string }> = {
  "en-IN": { phone: "Your phone number", send: "Send code", code: "Code from the message", sentTo: "Code sent to", signIn: "Sign in", again: "Change number" },
  "hi-IN": { phone: "आपका फ़ोन नंबर", send: "कोड भेजें", code: "मैसेज वाला कोड", sentTo: "कोड भेजा गया", signIn: "साइन इन करें", again: "नंबर बदलें" },
  "bn-IN": { phone: "আপনার ফোন নম্বর", send: "কোড পাঠান", code: "মেসেজের কোড", sentTo: "কোড পাঠানো হয়েছে", signIn: "সাইন ইন করুন", again: "নম্বর বদলান" },
  "pa-IN": { phone: "ਤੁਹਾਡਾ ਫ਼ੋਨ ਨੰਬਰ", send: "ਕੋਡ ਭੇਜੋ", code: "ਮੈਸੇਜ ਵਾਲਾ ਕੋਡ", sentTo: "ਕੋਡ ਭੇਜਿਆ ਗਿਆ", signIn: "ਸਾਈਨ ਇਨ ਕਰੋ", again: "ਨੰਬਰ ਬਦਲੋ" },
  "mr-IN": { phone: "तुमचा फोन नंबर", send: "कोड पाठवा", code: "मेसेजमधील कोड", sentTo: "कोड पाठवला", signIn: "साइन इन करा", again: "नंबर बदला" },
  "kn-IN": { phone: "ನಿಮ್ಮ ಫೋನ್ ಸಂಖ್ಯೆ", send: "ಕೋಡ್ ಕಳುಹಿಸಿ", code: "ಸಂದೇಶದ ಕೋಡ್", sentTo: "ಕೋಡ್ ಕಳುಹಿಸಲಾಗಿದೆ", signIn: "ಸೈನ್ ಇನ್ ಮಾಡಿ", again: "ಸಂಖ್ಯೆ ಬದಲಿಸಿ" },
};

export function SignInPage() {
  const [language, setLanguage] = useState<LanguageCode | null>(null);
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const w = WORDS[language ?? "en-IN"];

  async function sendCode(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await api("/auth/otp", { method: "POST", body: { phone } });
    setBusy(false);
    if (result.ok) setSent(true);
    else setError(problem(result));
  }

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await api("/auth/verify", { method: "POST", body: { phone, code, language } });
    setBusy(false);
    if (result.ok) window.location.href = "/setu";
    else setError(problem(result));
  }

  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <h1 className="font-display text-3xl font-bold">Vyapaar Setu</h1>
      {!language ? (
        <section className={`${CARD} mt-6`} aria-label="Choose your language">
          <p className="font-semibold">Choose your language · अपनी भाषा चुनें</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {LANGUAGES.map((l) => (
              <button key={l.code} type="button" lang={l.code} className={`${SECONDARY} text-lg`} onClick={() => setLanguage(l.code)}>{l.native}</button>
            ))}
          </div>
        </section>
      ) : !sent ? (
        <form className={`${CARD} mt-6`} onSubmit={sendCode} lang={language}>
          <label className={LABEL} htmlFor="phone">{w.phone}</label>
          <input id="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="98765 43210" className={`${INPUT} mt-1 text-lg`} value={phone} onChange={(e) => setPhone(e.target.value)} />
          <button type="submit" disabled={busy || phone.replace(/\D/g, "").length < 10} className={`${PRIMARY} mt-4 w-full text-lg disabled:opacity-50`}>{busy ? "…" : w.send}</button>
          <ErrorLine text={error} />
        </form>
      ) : (
        <form className={`${CARD} mt-6`} onSubmit={verify} lang={language}>
          <p className="text-muted">{w.sentTo} {phone}</p>
          <label className={`${LABEL} mt-3`} htmlFor="code">{w.code}</label>
          <input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} className={`${INPUT} mt-1 text-center font-display text-2xl tracking-[0.4em]`} value={code} onChange={(e) => setCode(e.target.value)} />
          <button type="submit" disabled={busy || code.replace(/\D/g, "").length < 4} className={`${PRIMARY} mt-4 w-full text-lg disabled:opacity-50`}>{busy ? "…" : w.signIn}</button>
          <button type="button" className="mt-3 min-h-11 w-full text-sm text-muted underline" onClick={() => { setSent(false); setCode(""); setError(null); }}>{w.again}</button>
          <ErrorLine text={error} />
        </form>
      )}
      <p className="mt-6 text-center text-sm text-muted"><Link href="/setu" className="underline">Use the passcode instead</Link></p>
    </main>
  );
}
