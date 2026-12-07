# Vyapaar Setu call server

Places real phone calls through Exotel and runs the audio through Sarvam. Spec:
`SPEC-phone-calls.md` (kept outside the repo). One Node 20 process, **exactly one instance**:
both legs of a deal call must reach the same process.

Milestones done: M1 (one leg: echo and Sarvam tests), M2 (two legs and the relay) and M3 (the trust layer).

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
- `src/modes/` M1 echo and Sarvam tests; `src/server.ts` routes
- Shared code from the web app is imported with `@/` (for example `@/lib/languages`), as in the app
