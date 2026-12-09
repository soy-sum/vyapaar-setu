# Vyapaar Setu: Phone-Call Build Spec (Hackathon Finale, 13 Dec)

> **For Claude Code.** Read this whole file first, then read the existing repo before writing any code.
> Build **one milestone at a time**. At the end of each milestone, stop, report what works, what
> doesn't, and the measured timings, and wait for my go-ahead before starting the next one.
> Work on the branch `phone-call`. Never push to `main`. Never deploy without asking me.

---

## 1. What we are building, in one paragraph

Today Vyapaar Setu is a browser prototype: two people take turns speaking into one laptop, and the
app translates between them (Hindi ↔ Bengali), checks every figure, and produces a deal record.
For the finale we are turning it into **real phone calls**. A seller (Soumya, Hindi) taps
**Start deal call** in the Setu app. Setu **phones her**, then **phones the buyer** (Abhinav,
Bengali). Each person only ever hears an AI agent in their own language: **Agent 1** talks only to
Soumya in Hindi, **Agent 2** talks only to Abhinav in Bengali. The two agents share one
conversation record, so whatever Soumya says reaches Abhinav in Bengali and the reverse. Every
figure is checked by plain code (not AI), read back, and confirmed by both sides. After the call,
both get a quotation on WhatsApp in their own language.

## 2. Decisions already made (do not revisit)

| Decision | Choice | Why |
|---|---|---|
| Who places calls | **Setu calls both people** (outgoing calls only). No incoming calls. | One call flow, no caller matching, works on the Exotel trial. |
| Telephony | **Exotel**, Voicebot applet (bidirectional audio streaming). Already enabled on our trial account. | Indian number, Indian rates. Twilio is a fallback only. |
| Audio path | **Raw audio** (Option B): Exotel streams call audio to our server; we run Sarvam speech-to-text and text-to-speech ourselves. | Cheapest, best Indian-language accuracy, provider-neutral. |
| Speech-to-text | Sarvam **saaras** streaming (8 kHz telephony audio). | Already used in the prototype. |
| Translation + deal terms | **Gemini Flash-Lite**, reusing the prototype's prompt. Translation field returned **first** in the JSON. | Already tuned. Translation first = we can start speaking sooner. |
| Text-to-speech | Sarvam **Bulbul** (streaming if available). | Already used; fast first audio. |
| Coordination | A **plain TypeScript state machine**. No LangGraph, no AI deciding who speaks or what happens next. | Predictable and testable. AI only translates and extracts terms. |
| Figures | Checked by the **existing deterministic deal engine** (unit hold, number check, floor nudge, read-back, paise, GST). | This is the trust layer; it must stay plain code. |
| Turn-taking | **Half-duplex**: one person speaks at a time. Pause detection, a short chime, and a "passing it on" filler line while we translate. | Simple, reliable, and natural for a relayed call. |
| Server | One Node 20 + TypeScript process (`/call-server`). **Exactly one instance.** | Both legs of a deal must reach the same process; the session lives in its memory. |
| Database | Supabase (Postgres + Realtime). | Deal history, catalogue, buyers, live transcript in the app. |

## 3. Architecture

```
 Setu app (existing Next.js)                 Exotel
 ├─ Buyers, Catalogue screens                  ├─ Leg 1: call to Soumya ─┐
 ├─ "Start deal call" button ──POST──┐         └─ Leg 2: call to Abhinav ┤ audio over WebSocket
 └─ Live transcript (Supabase realtime)│                                   │
                                       ▼                                   ▼
                          ┌──────────── call-server (one Node process) ────────────┐
                          │  CallSession (in memory, one per deal call)            │
                          │   ├─ seller leg  ── Agent 1 (Hindi)                     │
                          │   ├─ buyer leg   ── Agent 2 (Bengali)                   │
                          │   ├─ shared record  (who said what, both languages)    │
                          │   ├─ deal record    (checked figures and terms)        │
                          │   ├─ seller-only notes (floor price, private warnings) │
                          │   └─ Coordinator state machine                         │
                          │  Pipeline per turn: STT → Gemini → deal engine → TTS   │
                          └───────────────┬────────────────────────────────────────┘
                                          │ each turn saved as it happens
                                          ▼
                                     Supabase  ──►  WhatsApp Cloud API (quotation PDF)
```

### 3.1 Telephony adapter (provider-neutral)

All Exotel-specific code lives in `ExotelAdapter`. The rest of the server only sees this interface:

```ts
interface TelephonyAdapter {
  dial(to: string, leg: 'seller' | 'buyer', sessionId: string): Promise<{ callId: string }>;
  onAudio(cb: (leg, pcm16: Int16Array) => void): void;   // 8 kHz mono PCM16, normalised
  onDtmf(cb: (leg, digit: string) => void): void;
  onLegEvent(cb: (leg, event: 'answered' | 'ended' | 'no_answer' | 'busy' | 'failed') => void): void;
  sendAudio(leg, pcm16: Int16Array): void;                 // adapter handles framing and encoding
  sendMark(leg, name: string): void;                       // to know when playback finished
  clear(leg): void;                                        // stop current playback (barge-in)
  hangup(leg): Promise<void>;
}
```

A `TwilioAdapter` may be added later as a fallback. Don't build it unless I ask.

### 3.2 How Exotel connects to us (verify every detail against Exotel's CURRENT docs; don't guess)

- **Outgoing call:** Exotel's Calls/connect API, with our ExoPhone as `CallerId`, the number to
  dial, and the flow URL of our custom app (`EXOTEL_APP_ID`) so the answered call runs our flow.
  Add a status callback so we learn answered / no-answer / busy / completed.
- **The flow** ("setu test" in App Bazaar): Call Start → **Voicebot** → Hangup.
- **The Voicebot URL** is set to an **https endpoint on our server** (`GET /exotel/voicebot-url`),
  not a fixed wss address. Exotel calls it at the start of each call; we answer with the `wss://`
  URL for that specific call, including `session` and `leg` as query params.
- **Matching a call to its session:** when we `dial()`, store `exotelCallSid → { sessionId, leg }`
  in a map. When Exotel hits `/exotel/voicebot-url` with that CallSid, look it up and return the
  matching wss URL. (Confirm which call identifier Exotel sends to this endpoint.)
- **Audio format:** I expect raw 16-bit PCM, 8 kHz, mono, little-endian, base64 in JSON `media`
  events, plus `connected`, `start`, `dtmf`, `mark`, `clear`, `stop` events. **Confirm the exact
  format, event names, chunk-size rules, and how to send audio back**, then write converters and
  unit tests for them.
- **Trial limits:** calls only go to whitelisted numbers. Trial calls may play an Exotel
  announcement first; note it if you hear one.

## 4. The call, step by step

### 4.1 Before the call (in the app)
1. Soumya has a **product catalogue** (product, sizes/grades, selling unit, box weight in kg,
   floor price, optional list price) and a **buyer list** (name, phone, preferred language).
2. She opens a buyer and taps **Start deal call**. The app sends
   `POST /calls/start { sellerId, buyerId }` to the call server.
3. The server loads seller, buyer and catalogue from Supabase, creates the `CallSession`
   (everything known up front), and saves a `deal_calls` row with status `dialing_seller`.

### 4.2 Coordinator state machine

```
IDLE
 └─► DIALING_SELLER ──no answer──► ENDED (reason: seller_no_answer)
       └─answered─► SELLER_GREETING   Agent 1: "Namaste Soumya ji, Abhinav ji ko call kar rahe hain…"
             └─► DIALING_BUYER ──no answer/busy──► Agent 1 tells Soumya, then ENDED
                   └─answered─► BUYER_OPENING
                         1. AI disclosure (Agent 2, in buyer's saved language)
                         2. Language check: "Bengali mein baat karenge?" style yes/no,
                            or keypad: 1 = Bengali, 2 = Hindi, 3 = English
                            (supported: hi, bn, pa, mr, kn, en). Save the confirmed language.
                         3. Consent: "This call is assisted by AI that translates. OK?"
                            yes → continue; no → polite goodbye to Abhinav, Agent 1 tells Soumya, ENDED
                   └─► RELAY
                         Agent 1 to Soumya: "Abhinav ji jud gaye hain, aap boliye."
                         Agent 2 to Abhinav: "Soumya ji line par hain…"
                         loop:
                           LISTENING (both legs open)
                            └─ first final transcript wins the floor ─► TRANSLATING
                                 (speaker hears chime + "passing it on" filler;
                                  the other leg's audio is ignored until playback ends)
                            └─► CHECKING (deal engine; may add a private note to Soumya)
                            └─► SPEAKING_TO_LISTENER (TTS in listener's language)
                            └─► back to LISTENING
                         either side says the closing phrase, or both sides agreed on all terms
                   └─► CLOSING_READBACK
                         Both agents read back the full terms in their language:
                         product, size, quantity + unit, price per unit, total, GST, delivery, payment terms.
                         Each person answers yes/no (word match: "haan", "ha", "হ্যাঁ", "yes", "ok"…)
                         or keypad 1 = yes, 2 = no.
                   ├─ both yes ─► CONFIRMED ─► send quotation ─► goodbye ─► ENDED
                   └─ any no  ─► back to RELAY with "which part should change?"
```

Rules:
- **Agents relay, they never negotiate.** They never invent prices, accept or reject offers, or
  add opinions.
- **Seller-only items never enter the shared record and are never spoken on Abhinav's call:**
  the floor price, Agent 1's warnings, and local clarifications.
- **Floor nudge:** if a figure agreed or proposed is below Soumya's floor for that product and size,
  Agent 1 tells Soumya privately (e.g. "Yeh aapke floor ₹1,450 se kam hai"), and the turn still
  relays normally. Soumya decides; Setu never blocks.
- **Number check:** if the deal engine can't parse a figure confidently or the unit is unclear,
  Agent 1 or 2 asks **the speaker** to repeat or confirm before relaying it
  ("₹1,480 per box, sahi hai?"). The listener never hears an unchecked figure.
- **Units:** hold the unit (per box / per kg / per piece) as stated. Use box weight from the
  catalogue to convert only when both sides used different units, and say the conversion aloud.
- **Fixed phrases** (greetings, disclosure, filler, chime, goodbyes, read-back templates) are
  pre-generated with Bulbul at startup and cached as audio. Only dynamic text is synthesised live.

### 4.3 After the call
- Status set to `confirmed`, `not_confirmed`, or an `ended` reason.
- On `confirmed`: build a quotation PDF (Noto fonts for each script) **in each person's language**
  and send it on WhatsApp to both. Reuse any quotation code already in the prototype.
- The buyer's confirmed language is saved on his profile.

## 5. Data model (Supabase)

```
sellers      (id, name, phone, language, created_at)
buyers       (id, seller_id, name, phone, language, language_confirmed bool, created_at)
products     (id, seller_id, name, size_grade, unit, box_weight_kg numeric null,
              floor_price_paise int, list_price_paise int null, created_at)
deal_calls   (id, seller_id, buyer_id, status, end_reason, final_terms jsonb,
              started_at, ended_at)
turns        (id, call_id, seq, speaker 'seller'|'buyer'|'agent1'|'agent2',
              visibility 'shared'|'seller_only', lang, original_text, translated_text,
              terms jsonb, created_at)
```

- Money is always stored as **integer paise**.
- One floor price per product and size. (A per-buyer floor is out of scope.)
- No login for the demo: one hard-coded seller (Soumya). Keep `seller_id` everywhere so auth can be
  added later.
- Enable Realtime on `turns` so the app can show the live transcript.
- Server writes with the service-role key (server only, never in the browser).

## 6. App changes (existing Next.js app)

Keep the existing prototype and its 199 tests working. Add:
1. **Buyers**: list and an add form (name, phone, preferred language).
2. **Catalogue**: list and add/edit products (fields from section 5).
3. **Buyer page**: a **Start deal call** button, and a **live transcript** panel (Supabase realtime)
   showing each turn in both languages, with seller-only notes marked as private. This is what
   judges will watch on the projector during the demo.
4. **Deal history**: past calls with final terms and a link to the quotation PDF.

## 7. Speed target

Measure from **the moment the speaker stops talking** to **the first audio the listener hears**.
Target **under 2.5 s**, ideally around 1.8 s.

| Step | Budget |
|---|---|
| Pause detection (end of speech) | 500–700 ms |
| Final transcript from Sarvam | ~300 ms |
| Gemini (translation field first, streamed) | 600–900 ms |
| Deal engine | < 10 ms |
| Bulbul first audio | ~250 ms |
| Network and audio framing | ~100 ms |

Techniques: persistent sockets to Sarvam, streamed TTS, cached fixed phrases, the chime and filler
to cover the wait, server hosted close to India. Log every stage's timing for every turn.

## 8. Failure handling

| Situation | What happens |
|---|---|
| Seller doesn't answer | Call ends; app shows "Couldn't reach you." |
| Buyer doesn't answer / busy | Agent 1 tells Soumya; ends her call politely. |
| Buyer refuses consent | Polite goodbye to buyer; Agent 1 tells Soumya. |
| Unclear speech / empty transcript | Agent asks that person to repeat. After 2 tries, offers keypad for yes/no. |
| Figure can't be parsed confidently | Agent asks the speaker to confirm the figure before relaying. |
| Gemini or Sarvam error / timeout (> 5 s) | Agent says "Ek second, phir se bataiye" (in that language) and retries once. |
| One leg drops mid-call | The other agent says the line dropped; session saved; call ends cleanly. |
| Server restarts | Turns already in Supabase; the call ends; history is intact. |

## 9. Security and privacy

- All keys only in `/call-server/.env` (and Render's environment settings later). `.env` is in
  `.gitignore`. Provide `.env.example` with empty values.
- Never log keys, and mask phone numbers to the last 4 digits in logs.
- Verify that webhook requests really come from Exotel (use whatever signing or auth Exotel
  supports; at minimum a secret token in our URLs).
- The service must start without keys and fail clearly only when a call is attempted.
- No call recording.
- Seller-only notes must never be sent to the buyer leg; add a unit test that proves it.

### `.env.example`
```
EXOTEL_SID=
EXOTEL_API_KEY=
EXOTEL_API_TOKEN=
EXOTEL_SUBDOMAIN=          # e.g. api.exotel.com or api.in.exotel.com (from API settings)
EXOPHONE=
EXOTEL_APP_ID=
SARVAM_API_KEY=
GEMINI_API_KEY=
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
WHATSAPP_TOKEN=
WHATSAPP_PHONE_NUMBER_ID=
PUBLIC_HOST=               # public https host of the call server (tunnel or Render)
WEBHOOK_SECRET=
```

## 10. Hosting

- **While building:** run on my laptop behind a free tunnel (cloudflared). Document the exact
  commands in `/call-server/README.md`.
- **For rehearsals and the demo:** Render web service, Singapore region, paid starter plan (no
  sleeping), WebSockets on, **one instance, no autoscaling**. Add the Render config but **don't
  deploy** until I say so.
- Not Vercel or any serverless host (they can't hold a call's audio connection open).

## 11. Reusing the existing code

- Find the prototype's Gemini prompt and parser, the deal engine, and the Sarvam STT/TTS calls.
- Reuse them by importing (move shared modules into a `/shared` folder only if needed). Do not
  rewrite the deal engine.
- All 199 existing tests must still pass after every milestone.

## 12. Milestones (stop after each one)

### M1: Plumbing, one leg (Monday)
- `ExotelAdapter`: `dial()`, the `/exotel/voicebot-url` endpoint, the `/media` WebSocket, status
  callback, audio converters with unit tests.
- Echo test: my phone rings, I speak for 3 s, I hear myself played back.
- Sarvam test: I speak Hindi, the final transcript appears in the logs, then Bulbul speaks a
  fixed Hindi sentence on the call.
- Timing logged for 5 turns (end of speech → transcript → first TTS audio).
- **Done when** all three work on a real call and tests pass.

### M2: Two legs and the relay (Tuesday morning)
- `CallSession`, `POST /calls/start`, dial seller then buyer, the coordinator state machine
  (without the opening steps or deal engine yet).
- Soumya speaks Hindi → Abhinav hears Bengali; Abhinav speaks Bengali → Soumya hears Hindi.
- Chime, filler, floor lock (only one speaker at a time).
- **Done when** a 2-minute back-and-forth works between two real phones.

### M3: Trust layer (Tuesday evening)
- Gemini translation + terms (translation streamed first), deal engine on every turn, number
  confirmation, unit handling, private floor nudge to Soumya, closing read-back with yes/no on both
  sides.
- Unit tests for the state machine and for "seller-only never reaches the buyer."
- **Done when** a full electrode deal (e.g. 50 boxes, ₹1,480 per box, GST, delivery date) is
  confirmed by both sides on real phones, with every figure read back correctly.

### M4: Opening and failures (Wednesday morning)
- Buyer opening: AI disclosure, language check (speech or keypad), consent, language saved.
- Everything in section 8.
- **Done when** I can test: buyer says no to consent; buyer doesn't answer; one leg hangs up
  mid-call; garbled number. Each is handled gracefully.

### M5: App, database, WhatsApp (Wednesday afternoon)
- Supabase tables and Realtime, Buyers and Catalogue screens, Start deal call button, live
  transcript, deal history.
- Quotation PDF in each person's language, sent on WhatsApp to both after `CONFIRMED`.
- **Done when** I can add a buyer and product in the app, start a call from it, watch the live
  transcript, and both phones receive the quotation after confirming.

## 13. Out of scope for the finale

Incoming calls, the missed-call trigger, login/auth, multiple sellers, per-buyer floor prices,
referral links, call recording, WhatsApp heads-up message before the call, Twilio adapter,
autoscaling.

---

## 14. M6: Deals, the quotation card, WhatsApp confirmation, and the seller app (added 10 Dec)

> M1–M5 are built. M6 changes and adds to them. It does **not** change the trust layer: number
> checks, unit handling, private floor nudges and seller-only privacy stay exactly as built.
> Where this section conflicts with sections 1–13, this section wins.

### 14.1 Product hierarchy (guides every UI decision)

1. **The star is the Setu phone call.** Most of the seller's experience happens with the phone at her ear.
2. **Supporting: WhatsApp after the call.** The deal summary, the buyer's confirmation, the bill, reminders.
3. **Supporting: the Maker Setu app, a back office.** Setup, catalogue, buyers, starting calls, the live
   quotation card, collections and history. It never competes with the call.

What the seller checks first every morning: **who she has to collect money from, and who to ping.**
Today she records what was promised on a call by sending it over WhatsApp; bigger MSMEs then send a
quotation or invoice.

### 14.2 Data model: buyer × deal (replaces `deal_calls` as the unit of a deal)

One buyer has many deals. One deal can take several calls ("let me think" → a follow-up call). One deal
can have several summary/bill versions.

```
sellers   (+ business_name, city, gstin, certifications text, bill_type 'tax_invoice'|'estimate',
           default_gst_rate, default_payment_terms, phone verified via auth)
buyers    (unchanged; + company, city)
products  (+ hsn_code, gst_rate)
deals     (id, seller_id, buyer_id, title, status, terms jsonb, still_to_agree jsonb,
           credit_days, bill_date, due_date, paid_at, created_at, updated_at)
calls     (id, deal_id, seller_id, buyer_id, path 'phone'|'app', status, end_reason,
           started_at, ended_at)                      -- was deal_calls
turns     (call_id …, unchanged)
documents (id, deal_id, kind 'summary'|'proforma'|'estimate', version, lang,
           text, pdf_path, sent_at, wa_message_id, buyer_reply 'confirm'|'change'|null, replied_at)
```

- Migrate existing `deal_calls` rows: one deal + one call each. Keep the migration additive and
  reversible; don't drop data.
- Money stays in integer paise.

### 14.3 Deal statuses

| Status | Set when |
|---|---|
| `drafting` | the call is negotiating terms |
| `agreed_on_call` | both said yes at the read-back (or the seller tapped Confirm and the buyer said yes) |
| `summary_sent` | the WhatsApp deal summary went to the buyer (also the status after "let me think") |
| `changes_asked` | the buyer tapped **Change something** |
| `order_confirmed` | the buyer tapped **Confirm order** (written acceptance) |
| `bill_sent` | the seller reviewed and sent the proforma invoice / estimate |
| `paid` | the seller tapped **Mark paid** |

### 14.4 First-time vs returning buyer

- **Start deal call** asks: **New deal**, or **Continue "<deal title>"** when the buyer has an open deal.
- **First-time buyer** (or language not confirmed): full opening as built (who is calling, AI disclosure,
  language check, consent).
- **Returning buyer** with confirmed language: shorter opening, no language check; keep a one-line AI note
  and consent.
- **Seller-only context on the card** for returning buyers: last rate per product, any open deal, paid on
  time or not. Never spoken to the buyer.

### 14.5 Deal engine additions

- **Still to agree:** required terms = product, quantity + unit, rate, GST, payment terms, delivery
  (place + date). Optional = freight (defaults from settings), validity.
  The read-back cannot start while a required term is missing; Setu asks the right person for it
  ("Payment kab tak?"). The seller may skip a term from the card.
- **GST:** rate from the product (fallback: seller default). Different states → IGST; same state →
  CGST + SGST. The card and documents say which.
- **Payment terms → credit_days** (advance, on delivery, N days). `due_date = bill_date + credit_days`.
- **Change history:** every confirmed figure that later changes keeps old value, new value, who, when.

### 14.6 The quotation card (live, during the call)

Top to bottom, in the order a deal is agreed:

1. **Header:** buyer · city · language · status chip.
2. **Items:** product + size/grade · quantity + unit · rate per unit · line amount (calculated).
3. **Terms:** freight · delivery place and date · payment (advance % or credit days → due date) · validity.
4. **Totals:** subtotal → discount → freight → GST (IGST or CGST+SGST, with rate) → **grand total** (largest type).
5. **Still to agree:** the missing required terms, each with a Skip for the seller.
6. **Private strip (seller only, lock icon):** rate vs floor ("₹30 above your floor"); last rate to this buyer.

Figure states: confirmed = solid + checked mark; confirming = dashed + "confirming…";
changed = old value struck through beside the new one, with who changed it.

During read-back the card shows "Reading back…" and two slots, **You** and **Abhinav**, that fill with
yes/no. The seller can tap **Confirm** instead of saying yes (counts exactly like her spoken yes).

**New call → app events** (if not already sent): figure confirmed / changed, still-to-agree updated,
read-back started, seller yes/no, buyer yes/no, deal status changed.

### 14.7 After the call: summary first, bill after

1. Call ends → **WhatsApp deal summary** (text, no PDF) to the buyer in his language, copy to the seller in
   hers: items, rate, GST, freight, delivery, payment terms, total. Buttons: **Confirm order** /
   **Change something**. Status `summary_sent`. Sent also when the buyer said "let me think".
2. A WhatsApp webhook receives the tap → `order_confirmed` or `changes_asked`; the seller gets a
   WhatsApp ("Abhinav confirmed ₹87,320") and the app updates.
3. On `order_confirmed`, Setu drafts the bill per `bill_type`: **proforma invoice** (full tax details,
   HSN, GSTIN) or **estimate**. The seller opens **Review bill**, may edit, taps **Send** → PDF on
   WhatsApp to the buyer, `bill_sent`, `bill_date` set, `due_date` computed. Reuse the existing
   per-language PDF code.
4. The final GST tax invoice at dispatch is out of scope (later: "Mark dispatched", or Tally/Vyapar).

WhatsApp notes: for the finale, button messages may go inside the 24-hour window (both test phones
message the number first). Real use needs approved utility templates; prepare their text now.

### 14.8 Seller app screens

- **Sign in:** language picker first → phone → OTP. For the finale use Supabase Auth phone sign-in with
  **test phone numbers and a fixed OTP** (real SMS OTP in India needs DLT templates). Nothing else at
  sign-up.
- **Home**, top to bottom:
  1. **To collect:** buyer · amount · due date, most overdue first; actions **Remind on WhatsApp**
     (polite, buyer's language) and **Mark paid**.
  2. **To ping:** `summary_sent` with no reply for 24 h, `changes_asked`, calls that ended without
     agreement; actions **Call** or **Message**.
  3. One line: "₹X to collect this week · ₹Y overdue".
  4. **Get ready for your first bill** card (business name, city, GSTIN, bill type, products) until done.
  5. **Call a buyer**: main button pinned at the bottom.
- **Buyer page:** deals with status chips, last rate per product, amount owed, **Start deal call**.
- **Live call:** the quotation card (14.6) is the main element; conversation bubbles beneath it
  (original above, translation below); a large who's-talking line ("You're speaking", "Setu is
  translating…", "Abhinav is speaking").
- **Review bill:** draft bill, Edit, Send.
- **Profile / products:** fields from 14.2.

UI rules: phone-first at 390 px; one main action per screen in the bottom bar; Indian digit grouping
and a unit beside every figure; lock icon + "Only you see this" on anything private; no system words
(leg, session, interpreter, turn); every wait says what Setu is doing; every failure offers a next step.

### 14.9 Latency (do first)

Remove the 10 s wait. Default model + backup model from `.env`; if the default hasn't returned in
2,500 ms, start the backup in parallel and use the first valid result. One "still translating" filler
at 2.5 s. Log which model answered each turn. Benchmark candidates on 20 saved transcripts first.

### 14.10 M6 sub-milestones (stop and report after each)

| Step | Scope | Done when |
|---|---|---|
| M6.0 | Latency benchmark + backup model | p90 turn under 3 s on 20 replayed turns |
| M6.1 | Data model, migration, deal statuses | old calls migrated; tests pass |
| M6.2 | Deal engine: still-to-agree, GST type, credit days, change history; returning-buyer opening | unit tests; one real call per buyer type |
| M6.3 | Call → app events; quotation card UI; seller tap-Confirm | card fills live on a real call; tap-Confirm works |
| M6.4 | WhatsApp summary + buttons + webhook; review bill; proforma/estimate PDF | buyer taps Confirm on a real phone; bill arrives |
| M6.5 | Home (To collect, To ping), buyer page, Remind / Mark paid | home shows the confirmed deal with its due date |
| M6.6 | Sign-in (test OTP), profile and product fields | sign in on a phone; bill shows GSTIN and HSN |

If time runs short, cut in this order: buyer page history → profile extras → sign-in (keep the passcode)
→ returning-buyer opening. Never cut M6.0, M6.3, M6.4 or To collect.

### 14.11 Out of scope (still)

Voice setup of business details, freight per km or per city, WhatsApp heads-up template before the
call (send by hand for the demo), automatic reminders, UPI links, final tax invoice at dispatch,
Tally/Vyapar sync, "kacha bill" (bill types are tax invoice / estimate only).
