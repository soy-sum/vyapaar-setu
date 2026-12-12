# Vyapaar Setu call server

Places real phone calls through Exotel and runs the audio through Sarvam. Spec:
`SPEC-phone-calls.md` (kept outside the repo). One Node 20 process, **exactly one instance**:
both legs of a deal call must reach the same process.

Milestones done: M1 (one leg: echo and Sarvam tests), M2 (two legs and the relay), M3 (the trust layer), M4 (the buyer's opening and failures) and M5 (app, database, WhatsApp).

## Run it on your laptop

```powershell
cd call-server
npm install
copy .env.example .env      # then fill in the values
npm test
npm run dev                 # listens on http://localhost:8080
```

It starts without any keys. `GET /health` lists which settings are missing (names only).

### Public address (cloudflared)

Exotel must reach the server over https. In a second terminal:

```powershell
winget install --id Cloudflare.cloudflared
cloudflared tunnel --url http://localhost:8080
```

It prints `https://<random>.trycloudflare.com`. Put the host part in `.env` as `PUBLIC_HOST`
and restart `npm run dev`. A quick tunnel gets a new address every time it starts, so steps
2 and 3 below must be redone after each restart (a named Cloudflare tunnel avoids that).

### Exotel setup (once per tunnel address)

1. Trial accounts only call whitelisted numbers: add your phone under the account's verified numbers.
2. App Bazaar, flow **setu test**: Call Start → **Voicebot** → Hangup.
3. Voicebot applet: URL = `https://<PUBLIC_HOST>/exotel/voicebot-url?token=<WEBHOOK_SECRET>`,
   sample rate 8000, recording off. Exotel calls this URL at the start of each call and we
   answer with the `wss://` address for that call.
4. Copy the flow's app id into `EXOTEL_APP_ID`.

### M1 tests

```powershell
npm run call -- echo +91XXXXXXXXXX     # speak, pause, hear yourself
npm run call -- sarvam +91XXXXXXXXXX   # speak Hindi; transcript and timings appear in the logs
npm run sarvam:check                   # no phone: Bulbul at 8 kHz → realtime speech-to-text
npm run sarvam:check -- bn-IN bn-IN    # the same in Bengali (CHECK_TEXT="…" for your own sentence)
```

Log lines to look for: `sarvam: transcript`, `turn timing` (ms from when you stopped
talking: `sttSpeechEnd`, `transcript`, `ttsFirstAudio`, `firstAudioSent`) and, every 5 turns,
`timing summary`. Trial calls may begin with an Exotel announcement before our greeting.

### M2: a deal call between two phones

```powershell
npm run deal -- +91SELLER +91BUYER              # Hindi seller, Bengali buyer
npm run deal -- +91SELLER +91BUYER hi-IN mr-IN  # any of hi, bn, pa, mr, kn, en (-IN)
npm run deal:check                               # no phone: the demo deal through Gemini and the engine
```

Setu rings the seller, tells her it is calling the buyer, rings the buyer, greets both, and
then relays: one person speaks at a time. The speaker hears a chime and "one moment, passing
it on" while the turn is translated; the listener then hears it in their own language. Audio
from the other side is ignored until playback ends. If the buyer doesn't answer or is busy,
or a line drops, the other side is told and the call ends. Both phones must be whitelisted
on a trial account. Log lines: `turn heard`, `turn translated`, `turn timing`, `phase`.

How it is built: `src/call/coordinator.ts` is a pure state machine (`step(state, event)` →
new state and actions); `src/call/session.ts` carries out the actions (dial, play cached
phrases, speak, translate, hang up) and feeds results back as events. Fixed phrases
(`src/call/phrases.ts`, six languages) are synthesised while the phones ring. If Exotel
never confirms a mark, the call carries on 3 s after the audio should have ended.

### M3: the trust layer

Every turn goes through the web app's own deal engine (`lib/deal`), unchanged:
speech-to-text → the prototype's interpreter (`LlmProvider.extract`, which checks every number
against the transcript) → `processTurn` → what each side hears, from the prototype's templates
(`renderAction`). `src/call/deal-desk.ts` does this. So, on the phone:

- **Units:** a price with no unit is asked of its speaker ("₹1,480 — per box or per kg?") and
  the other side hears nothing until it is clear.
- **Number check:** if the interpreter is unsure of a turn with figures (confidence below
  `NUMBER_CHECK_BELOW`, default 0.85), its speaker hears the figures and says yes or no, or
  presses 1 or 2. The listener never hears an unchecked figure.
- **Floor nudge:** an offer below the floor is relayed, then Agent 1 tells only the seller.
  Private lines are dropped for the buyer's leg twice over (`outputsFor` and the session).
- **Close and read-back:** "deal final" (or agreeing with every term settled) reads the final
  terms to both, each in their language, from templates. Each answers yes/no by voice or keypad;
  a no goes back to bargaining with "what should change?". Both yes → confirmed → goodbye.
- **Record:** `GET /calls/:id` returns the shared turns, `sellerNotes` (seller only) and the
  final terms. The buyer must never be shown `sellerNotes`.

Measured with `npm run deal:check`: each turn's interpretation takes 0.8–1.7 s; a yes or
no to the read-back takes no LLM call.

### M4: the buyer's opening and failures

When the buyer answers, the seller hears "Abhinav has answered, we're asking for his consent".
The buyer hears, in his saved language: who Setu is (an AI interpreter), who wants to talk, and
"shall we speak in Bengali?" with keys: 1 = his saved language, then Hindi, English (or Bengali).
He can say yes, say a language's name ("হিন্দিতে বলুন", "English please"), or press a key. Then:
"this call is assisted by AI that translates, and the deal terms will be noted. Do you agree?"

- **Yes:** both are told the other is on the line, and the relay starts in his chosen language.
- **No:** a polite goodbye to him, the seller is told he declined, and the call ends
  (`buyer_declined`). Nothing is relayed without consent: three unclear answers count as no.
- The opening is understood from word lists and keys only (`src/call/answers.ts`), no LLM.
- The buyer is heard in his saved language from the start, and in his new one as soon as he
  picks it. Not Sarvam's "auto": on 7 Dec it wrote Bengali in Latin letters.

Failures (SPEC 8):

| Situation | What happens |
|---|---|
| Seller doesn't answer | Call ends (`seller_no_answer`) |
| Buyer doesn't answer / busy | Seller is told, then hung up |
| Buyer refuses consent | Goodbye to buyer, seller is told |
| Unclear speech (≥ 0.6 s of voice, empty transcript) | "Please say that again"; on a yes/no question the second miss adds "press 1 for yes, 2 for no". Line noise alone is ignored |
| Figure not confidently understood | Read back to its speaker for yes/no first (M3) |
| Interpreter slow | Both models are asked at once (`INTERPRETER_BACKUP_AFTER_MS=0`) and the first valid answer wins; the speaker hears "still translating" at 2.5 s; only at 6 s (`interpretTimeoutMs`) is the speaker asked to repeat |
| Interpreter or speech service failing | The default failing starts the backup at once; if every model fails, the turn is tried once more within the same 6 s, then "please say that again". Text-to-speech falls back from streaming to a single request |
| One leg drops | The other is told; the record so far is kept; the call ends |
| Server restarts | Both audio sockets close and Exotel ends the calls (history in Supabase comes with M5) |

The buyer's confirmed language and consent are in `GET /calls/:id` (`buyer.language`,
`buyer.savedLanguage`, `buyer.consent`); M5 saves them to his profile.

### M5: the app, the database and WhatsApp

**Supabase.** `supabase/migrations/20261207000000_phone_calls.sql` creates `sellers`, `buyers`,
`products`, `deal_calls` and `turns` (money in integer paise), turns on RLS with no policies
(the public key can read nothing: products hold floor prices, turns hold seller-only notes),
adds `turns` to Realtime, and creates a private `quotations` storage bucket.
`supabase/seed.sql` adds the demo seller (Soumya) and her three electrodes. Only servers touch
the database, with the service-role key: the web app's `/api/setu/*` routes and this server.

**The app** (`/setu` in the web app): Buyers (and your own profile: phone and language),
Catalogue (lowest price, list price, unit, box weight, for the products the deal engine knows),
a buyer's page with **Start deal call** and the live transcript, and Deal history. The live
transcript polls `/api/setu/calls/:id` every second rather than using Realtime in the browser,
which would need a public read policy. Seller-only notes are shown, marked private: it is the
seller's app. Set `SETU_PASSCODE` on any public deploy.

**A call from the app:** the web app sends `POST /calls/start { buyerId }` here. This server
loads the seller, buyer and catalogue (her floors become the engine's floors), creates the
`deal_calls` row, saves every record line to `turns` as it happens, keeps `status` current,
and at the end saves the reason, final terms and the buyer's confirmed language.

**Quotation:** when both confirm, `src/quotation` renders the quotation PDF in each person's
language (pdfkit with the app's Noto/Inter fonts; `npm run quotation:check -- <folder>` writes
samples), stores both in the `quotations` bucket, and sends each person their own on WhatsApp
(upload, then a document message). WhatsApp only allows that within 24 hours of the person
writing to your number; otherwise set `WHATSAPP_TEMPLATE` to an approved template with a
document header. The result per person is saved on the call and shown in the app.

Setup:
1. Create a Supabase project; run the migration and `seed.sql` (SQL editor, or `supabase db push`).
2. Web app `.env`: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CALL_SERVER_URL`
   (e.g. http://localhost:8080), `WEBHOOK_SECRET` (same as here), `SETU_PASSCODE`.
3. This server's `.env`: the same `SUPABASE_*`, plus `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`.
4. Open http://localhost:3000/setu, add your phone in the profile, add a buyer, press Start deal call.

### App-to-phone calls (one phone is enough)

An addition, not a replacement: **Start deal call** still rings both phones. **Call from the
app** (buyer page) makes the seller's browser her side of the call and phones only the buyer.

- `src/browser/legs.ts`: `BrowserLegs` speaks the same `TelephonyAdapter` interface as Exotel, and
  `TelephonyRouter` sends an app call's seller leg to the browser, everything else to Exotel. The
  coordinator, deal engine, buyer opening, records and quotation do not change.
- `POST /calls/start { buyerId, mode: "app" }` needs no seller phone and answers with
  `join: wss://<PUBLIC_HOST>/browser/<token>`. The token is random, single use, for that call
  only, and expires after 90 s (the call then ends as "seller didn't answer"). The browser never
  sees `WEBHOOK_SECRET`.
- Audio both ways is 8 kHz PCM16 binary frames, like a phone leg; the browser
  (`lib/finale/app-call.ts`, `pcm.ts`, `public/setu-mic-worklet.js`) brings its microphone down to
  8 kHz and plays Setu's audio, then reports each mark once it has played. Control messages are
  JSON: `ready`, `mark`, `clear`, `phase` (and whether her voice counts now), `ended`; from the
  browser `played`, `key` (on-screen Yes = 1, No = 2) and `hangup`.
- Needs the tunnel (`PUBLIC_HOST`) like any call, and a browser on `localhost` or https for the
  microphone. Headphones help: Setu's voice from speakers can reach the microphone, though her
  side is only listened to on her turn.
- Later: send 16 kHz from the browser for better recognition; push-to-talk to end her turns
  without the silence wait.

### Deals (M6.1)

A buyer has many deals; a deal has one or more calls (`calls`, which replaces `deal_calls`) and
documents (summary, bill; for now the M5 quotation PDFs, kind `quotation`). Migration
`supabase/migrations/20261210000000_deals.sql` is additive: each old `deal_calls` row became one deal +
one call with the same id, turns now point at `calls`, and `deal_calls` is kept untouched. Undo:
`supabase/down/20261210000000_deals.down.sql` (copies newer calls back first, so nothing is lost).

`POST /calls/start { buyerId, dealId?, mode? }`: with `dealId` the call continues that deal (if its
status allows; a confirmed order refuses with `DEAL_CLOSED`), otherwise a new deal starts. The deal's
status only moves through `lib/finale/deal-status.ts` (drafting → agreed_on_call → summary_sent →
changes_asked / order_confirmed → bill_sent → paid). At the end of a call the deal takes the terms,
credit days and a title from its first product ("E6013 2.5 mm · 50 box").

### Interpreter models (M6.0)

`src/call/race.ts`: the default model (`INTERPRETER_MODEL`) and the backup (`INTERPRETER_BACKUP_MODEL`)
are asked at once (or the backup after `INTERPRETER_BACKUP_AFTER_MS`, or when the default fails), and the first valid answer
is used. Valid = the prototype's `LlmProvider` returned it, so it parsed and passed the number and
script checks; one that fails them is ignored. Each turn's log line says which model answered
(`model`, `modelMs`, `raced`). Other providers: `anthropic:<model>` or `openai:<model>`, each with
its own key; a missing key is named, never guessed.

Benchmark: `npm run llm:bench -- [rounds] [models…]` runs 20 saved turns (`bench/turns.ts`: the demo
deal with known answers, plus real phone transcripts) through each model with the real prompt and
deal context, and times Bulbul's first audio. Results go to `bench/results/`.

## WhatsApp on Twilio's sandbox (finale, 12 Dec)

Meta's WhatsApp needs a registered business, so the finale uses Twilio's WhatsApp sandbox
(`WHATSAPP_PROVIDER=twilio`; the Meta code below stays for later). The summary is plain text
ending "Reply 1 to confirm the order, 2 to change something" in the buyer's language; he replies
1 / haan / হ্যাঁ / yes / confirm, or 2 / na / না / change. Only his own number counts. PDFs go as
24-hour Supabase links (Twilio fetches them).

Setup:

1. `call-server/.env`: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM` (the sandbox
   number, usually +14155238886). Restart the call server.
2. Twilio Console > Messaging > Try it out > Send a WhatsApp message > Sandbox settings:
   **When a message comes in** = `https://<PUBLIC_HOST>/whatsapp/twilio`, method POST. Save.
   The signature covers this exact URL, so it must match `PUBLIC_HOST` (update both when the tunnel changes).
3. Each phone (seller and buyer) sends the sandbox's "join <code>" message to the sandbox number
   once. Sandbox sessions last 72 hours; send it again after that.

## WhatsApp: summary, buyer's taps, bill (M6.4)

When a call ends with terms to state, Setu sends the buyer a WhatsApp deal summary in his language
with two buttons, **Confirm order** and **Change something**, and the seller a copy in hers. A tap
comes back to `POST /whatsapp/webhook` and moves the deal (only by `lib/finale/deal-status.ts`).
After Confirm order the seller reviews the bill in the app and sends it as a PDF.

Setup, once:

1. In `call-server/.env`: `WHATSAPP_VERIFY_TOKEN` (any string you choose) and `WHATSAPP_APP_SECRET`
   (Meta app > App settings > Basic > App secret). Restart the call server.
2. Meta app > WhatsApp > Configuration > Webhook: callback URL `https://<PUBLIC_HOST>/whatsapp/webhook`,
   the same verify token; then subscribe to the **messages** field. With a quick tunnel, the URL
   changes when the tunnel restarts: update it here too (as for Exotel).
3. For a test: both phones send any message to the business number first (the 24-hour window),
   and the buyer's number is on the test number's recipient list.

Without these, summaries are still saved on the deal (the app shows "not sent"), and the seller can
tap **"<buyer> confirmed another way"** to move on to the bill.

Templates for real use (outside the 24-hour window each needs Meta's approval, category Utility):

- `deal_summary` (body, buttons Quick reply "Confirm order", "Change something"):
  "Deal summary from {{1}}: {{2}}. Total {{3}}. Tap Confirm order, or Change something."
- `order_confirmed_seller`: "{{1}} confirmed the order: {{2}}. Review and send the bill in Setu."
- `bill_document` (header: document): "{{1}} {{2}} from {{3}}."
- `payment_reminder`: "Namaste {{1}}, a gentle reminder from {{2}}: {{3}} for bill {{4}} was due on {{5}}. Thank you."

Each needs its own copy per language (hi, bn, pa, mr, kn, en); the texts are in `lib/i18n/messages.ts`.

## Demo safety (12 Dec)

- **Stale results are dropped.** Every interpreter result is tied to its turn: a late answer (the
  turn timed out, or a newer one began) or a repeat never changes the deal (`DealDesk.claim`).
- **Confirm once per read-back.** The card carries the read-back's `version`; a tap from an
  earlier read-back is refused (`STALE_VERSION`), a second tap is `ALREADY_CONFIRMED`.
- **Each WhatsApp message once.** Twilio's MessageSid and Meta's message id are claimed in memory
  and in Supabase (`inbound_messages`) before the reply is handled.
- **Post-call sends retry** (summary, bill, reminder): 3 tries, 1 s then 4 s apart, for passing
  failures only; they run after the call has ended and never hold it up. Anything not sent shows
  **Retry** on the deal page (`POST /deals/:id/resend`).
- **Health and shutdown.** `GET /health` gives `liveCalls` and `draining`. Ctrl-C or SIGTERM stops
  new calls (`503 DRAINING`), waits for live calls to end and their saves and messages to finish
  (up to 10 minutes), then exits. A second Ctrl-C exits at once.

## Security

- Keys live only in `call-server/.env` (ignored by git) or the host's environment settings.
- Exotel routes and the audio socket need `WEBHOOK_SECRET` (in the URL, compared in constant time).
- Logs never include keys; phone numbers show only their last 4 digits. No call recording.

## Layout

- `src/telephony.ts` the provider-neutral `TelephonyAdapter`
- `src/exotel/` `adapter.ts` (dial, voicebot URL, status callback, media socket), `protocol.ts` (messages)
- `src/audio.ts` PCM16 ↔ base64, Exotel chunking (320-byte frames, 3.2 KB minimum), WAV header strip
- `src/endpoint.ts` loudness-based end-of-speech detector; `src/timing.ts` per-turn timings
- `src/sarvam/` realtime speech-to-text (saaras:v4, 8 kHz) and streaming Bulbul (bulbul:v3, 8 kHz linear16)
- `src/call/` coordinator (state machine), session (runs it), deal-desk (engine + record), phrases, speech services
- `src/calls.ts` starting a call from Supabase and saving it; `src/quotation/` PDF, WhatsApp, delivery
- `src/modes/` M1 echo and Sarvam tests; `src/server.ts` routes
- Shared code from the web app is imported with `@/` (for example `@/lib/languages`), as in the app
