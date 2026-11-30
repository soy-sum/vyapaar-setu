# Vyapaar Setu

**Two businesses, two languages, one deal with every number agreed.**

Built for the Scaler x Wispr "India Runs on Voice" hackathon.

**Live link:** https://vyapaar-setu.onrender.com (free hosting: the first visit after a quiet spell can take a minute)

An electrode manufacturer in Ludhiana speaks Hindi. A distributor in Kolkata speaks Bengali. Vyapaar Setu sits between them on the call. It:

- interprets every turn by voice, in the first person;
- fills a live deal card as they talk;
- asks when a number has no unit ("per box or per kg?") and holds the offer back until it is clear;
- shows each speaker the numbers it understood, and sends nothing until they confirm;
- shows the seller each price the buyer offers, with a private warning below the lowest price set in Settings;
- reads the final terms back to each side in their own language, and needs a yes from both;
- ends with the quotation already made: the seller sends it, and the buyer accepts it or asks for a change, each in their own language (a WhatsApp preview).

## Run it

With Docker running:

```
git clone https://github.com/soy-sum/vyapaar-setu.git
cd vyapaar-setu
docker compose up --build
```

The first build takes a few minutes. Port 3000 must be free.

Open http://localhost:3000. **No API keys and no `.env` file are needed.**

## Try it in two minutes, without keys

1. Select **Try the sample deal**.
2. Press whichever talk button is highlighted: **Space** for the seller, **Enter** for the buyer.
3. Watch for the amber price with no unit, the private floor warning, the "didn't catch that" turn, the read-back and the quotation. The total is ₹8,56,680.

The words are scripted. Every question, warning, read-back and total comes from the real deal engine. The voices are recorded once with Sarvam (`public/sample`), so it has sound in any browser.

Without keys you also get the full screen, the language pickers, Settings, and `GET /api/health`, which says which keys are present (true or false only). Live voice says clearly that a key is needed.

## Use live voice

You need a [Sarvam](https://www.sarvam.ai) key and an LLM key (Gemini is the one we tested).

**In the app:** open Settings and paste both. They stay in your browser and go only to this app's own server, which passes them to Sarvam and your LLM provider.

**On the server:** copy `.env.example` to `.env`, fill it in, and restart with `docker compose up`. Server keys are used first.

| Variable | Purpose |
|---|---|
| `SARVAM_API_KEY` | Speech-to-text and text-to-speech |
| `LLM_API_KEY` | Key for Gemini, OpenAI or Anthropic |
| `LLM_PROVIDER` | `gemini`, `openai` or `anthropic`. Optional if the key shows whose it is |
| `LLM_MODEL` | Optional for Gemini (default `gemini-3.5-flash-lite`) |
| `SARVAM_STT_MODEL` | Optional (default `saaras:v4`) |
| `SARVAM_TTS_MODEL`, `SARVAM_TTS_SPEAKER` | Optional (default `bulbul:v3` and its own speaker) |
| `MAX_TURNS_PER_SESSION` | Live turns per browser session on this server's keys (default 40). People using their own keys are not limited |

Then select **Start live call**, allow the microphone, and have each side say yes (or select **Start**). **Hold** a talk button while you speak, or tap to start and tap to send. Space talks for the seller and Enter for the buyer. The microphone needs `localhost` or an `https://` address.

## How it works

```
hold to talk -> Sarvam speech-to-text -> one LLM call: translate + extract
             -> ground check -> deal engine -> Sarvam voice to the right side
```

- **Numbers spoken to the other side are checked against the transcript and corrected from the deal record.** [`lib/deal/ground.ts`](lib/deal/ground.ts) compares every number in the translation with every number in the transcript, in any of our scripts. On a mismatch the LLM gets one retry. If it is still wrong, its sentence is not spoken: Setu says the deal's own values from fixed templates, and shows the LLM's sentence greyed out and tagged. If the deal record cannot cover what was said, Setu asks the speaker to repeat. Units that were not said are removed. Number words are read too (all of 1 to 99, hundreds, thousands and lakhs in Hindi and Bengali; the common ones in the other languages). If some could not be read, the green "Numbers checked" line is not shown. The check compares the numbers themselves, not which item each belongs to: the read-back, confirmed by both sides, is what settles that.
- **The deal engine is plain TypeScript** with no AI in it: [`lib/deal/engine.ts`](lib/deal/engine.ts). Units, floors, conflicts, totals and read-backs are all rules.
- **Setu's own lines are fixed templates** in six languages: [`lib/i18n/setu-lines.ts`](lib/i18n/setu-lines.ts).
- **Providers can be swapped** in one place: [`lib/providers/index.ts`](lib/providers/index.ts).

**Languages:** English, Hindi, Bengali, Punjabi, Marathi and Kannada. Hindi and Bengali are the demo pair. The Punjabi, Marathi and Kannada wording still needs a native speaker's review.

## Limits of this prototype

- One screen shared by both sides; no phone calls and no real WhatsApp message.
- The seller and buyer logins are a demo: no passwords, and both are in one browser.
- Deal state lives in the browser until the page is reloaded.
- The turn limit is a simple cost guard kept in memory, not abuse protection.

## Develop

```
npm install
npm run dev
npm test
npm run sarvam:check   # with keys in .env: one real Sarvam call
npm run sample:audio   # with keys in .env: records any missing sample lines
```

Needs Node 20.18.1 or newer. Built with Next.js, TypeScript and Tailwind CSS. Fonts are bundled, so nothing loads from the internet except the voice and LLM calls.
