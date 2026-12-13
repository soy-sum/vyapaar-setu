# Vyapaar Setu

**Never commit keys. The app must start without keys.**

The full build spec is `docs/SPEC.md`. Build it chunk by chunk (section 13), one commit per chunk. Done: all six chunks. Live link: https://vyapaar-setu.onrender.com (Render free plan, public-repo deploy, so redeploy by hand after a push).

## Product
A voice-first web app for cross-language B2B sales calls (Scaler x Wispr "India Runs on Voice" hackathon, Round 2; due 30 Nov 2026, 11:59 pm IST). An MSME electrode manufacturer in Ludhiana (speaks Hindi) negotiates with a new distributor in Kolkata (speaks Bengali). Each speaks their own language. The app:
- interprets every turn by voice;
- fills a live deal card: product, size, quantity, unit, price, credit days, freight, delivery;
- catches ambiguities ("per box or per kg?");
- privately warns the seller when an offer is below his floor price (never reveal the floor to the buyer);
- reads final terms back to both sides in their own languages;
- produces a bilingual quotation in a mock WhatsApp screen.

Prototype format: one screen split in two (seller left, buyer right), a push-to-talk button per side. No real phone calls.

## Hard submission rules (must never break)
1. Public GitHub repo; starts with ONE command: `docker compose up`.
2. Served on port 3000 (`ports: - "3000:3000"`), showing our main screen, not a default page.
3. Starts and shows its main screen with no API keys and no `.env` file. Features needing keys show a clear "API key not set" message and never crash.
4. `.env.example` has placeholder values only. Never commit real keys. `.env` stays in `.gitignore`.
5. All code written during the hackathon (300+ lines of our own). No large starter templates.

## Stack
Next.js (App Router), TypeScript, Tailwind CSS, Node 20. Multi-stage Dockerfile and docker-compose.yml. Inter, Space Grotesk and Noto Sans Devanagari, Bengali, Gurmukhi and Kannada bundled with @fontsource. Look and feel follows `docs/design-tokens.md`: identity colours are never used for status. No database: deal state lives in the browser session.

## Speech-to-text
Sarvam `saaras:v4`, `mode="transcribe"`. Check docs.sarvam.ai before changing; never use a deprecated model.

## Key handling
- Server env keys first, then `x-*` request headers (Settings panel, stored in localStorage), else `{ error: "KEY_NOT_SET" }`. See `lib/server/keys.ts`.
- LLM provider, key and model resolve together from one source. A missing provider comes from the key's prefix; never guess one.
- Keys never reach logs, responses or the client bundle. Client code sends them only to our own API routes.
- Values starting with `your_` count as not set.
- Turns are counted by the `vs_session` cookie (set by `/api/health`) and `x-turn-id`. Without the cookie, callers share one allowance per address. Limit: `MAX_TURNS_PER_SESSION` (default 40). Cross-site calls are refused.

## Folder map
- `app/` page, layout, styles; `app/api/` has `health`, `stt`, `translate-extract`, `tts`
- `components/` UI: `SplitCallScreen.tsx` picks the screen (Start, call, ReadBackScreen, QuotationScreen); one file per part. The quotation is a draft until the seller sends it, then the buyer accepts or asks for a change
- `lib/providers/` `SpeechToText`, `Translator`, `TextToSpeech`, `DealExtractor` interfaces; `sarvam.ts`, `llm.ts` (Gemini, OpenAI, Anthropic), `interpret-prompt.ts`, `http.ts` (timeouts, retries, safe errors); `index.ts` is the only place that picks a provider
- `lib/deal/` deterministic deal engine, pure TypeScript with no APIs: `engine.ts` (rules), `state.ts`, `types.ts`, `pricing.ts` (units, floors, totals), `lines.ts` (puts actions into words), `quotation.ts`, `offers.ts` (buyer offers for the seller's tile, and which turns need a number check), `extraction.ts` (makes LLM output safe), `format.ts`
- `lib/i18n/` `setu-lines.ts` (every Setu line in 6 languages) and `labels.ts` (screen labels). Hindi and Bengali must match `docs/SPEC.md`; Punjabi, Marathi and Kannada need native-speaker review
- `lib/demo-login.ts` demo login (no passwords, one browser): the buyer's login never shows the deal card, floors or an unsent quotation
- `lib/catalogue.ts` products, prices, floors, aliases; `lib/floor-settings.ts` the seller's own floors (Settings, this browser only, never sent; live calls carry them in `DealState.floors`)
- `lib/call/` runs a call on screen: `useCall.ts` (captions, transcript, playing engine actions in order) and `speech.ts` (browser voices). `useLiveCall.ts` (push-to-talk turns), `recorder.ts`, `live-voice.ts`, `latency.ts`, `failures.ts` (what each failure offers the user), `loudness.ts`, `useTalkKeys.ts` (Space = seller, Enter = buyer)
- `lib/sample-deal/` keyless guided replay: only words and extractions are scripted, the real engine does the rest. Every line has a recording in `public/sample` (a test checks); after changing wording run `npm run sample:audio`
- `lib/server/` server-only key resolution, session cookie, turn limit, responses
- `lib/languages.ts` exactly 6: en, hi, bn, pa, mr, kn; `lib/headers.ts`, `lib/client-settings.ts` bring-your-own-key plumbing
- `app/setu/`, `components/setu/`, `app/api/setu/` the phone-call app (buyers, catalogue, Start deal call, Call from the app, live transcript, history). App-to-phone: `lib/finale/app-call.ts`, `pcm.ts`, `public/setu-mic-worklet.js`; the call server side is `call-server/src/browser/`. `lib/finale/` server-only Supabase access (`db.ts`, service-role key, never in the browser), route guard with optional `SETU_PASSCODE` (`api.ts`). Deals (M6.1): a buyer has many deals, a deal has calls and documents; statuses move only through `lib/finale/deal-status.ts`. `supabase/` migration and seed. Without Supabase keys these pages say so and the browser demo is unaffected. M6.3–M6.6: live quotation card `lib/deal/card.ts` (saved on `calls.live`); WhatsApp summary, buyer's taps (`call-server/src/deals/`, `/whatsapp/webhook`), bill `lib/finale/bill.ts` (proforma or estimate PDF from the call server); home `lib/finale/home.ts` (To collect, To ping); phone sign-in `lib/finale/session.ts` (Supabase test OTP, signed cookie; the passcode still works); messages in `lib/i18n/messages.ts`. "Behind the call" (13 Dec): each turn's trace (`lib/finale/trace.ts` types, built read-only in `call-server/src/call/trace.ts`, emitted after the turn, saved on `turns.trace`), shown in the seller's app (`components/setu/BehindTheCall.tsx`); it may hold her floor and never goes toward the buyer
- `call-server/` phone calls (finale spec `SPEC-phone-calls.md`, branch `phone-call`): separate Node 20 process, its own package.json, tests and `.env`; excluded from the web app build and Docker image. Exactly one instance. See `call-server/README.md`

## Deal engine rules
- The LLM is not trusted: `lib/deal/ground.ts` removes units that are not in the transcript, compares the numbers on the card and in the translation with the transcript (`numbers.ts`), and rejects the wrong script. A translation whose numbers are still wrong after one retry is never spoken: the engine emits `deliver_corrected`, built from the card, or asks again. A real model invented a unit and used the wrong script.
- Never guess a number, unit, product or size: unclear is asked, and the other side hears nothing until it is clear. Phone calls only (`rules.productOnCard`, agreed 13 Dec): a product Setu cannot match does not stop the call; the line waits on the seller's card ("unmatched") until she picks it, and the read-back waits for that. A unit still unclear after Setu asked twice is passed on as said (only if its figures checked out); the field stays unclear and must be settled before the read-back. Nothing is ever guessed.
- All changes go through `processTurn`, `didntCatch` or `requestClose`. They never mutate their input.
- Floor prices appear only in actions marked `silent` and addressed to the seller.
- Final numbers are spoken from templates in `lib/i18n/setu-lines.ts`, never from the LLM.

## Check before every commit (commit only if it passes)
`npm test` and `npm run build`, then with no `.env`: `docker compose up --build` and open http://localhost:3000.
