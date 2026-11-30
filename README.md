# Vyapaar Setu

A voice-first web app for cross-language B2B sales calls, built for the Scaler x Wispr "India Runs on Voice" hackathon.

An electrode manufacturer in Ludhiana speaks Hindi. A distributor in Kolkata speaks Bengali. Vyapaar Setu will interpret each turn, fill a live deal card, catch ambiguities, privately warn the seller about offers below the floor price, read the final terms back to both sides, and produce a bilingual quotation.

**Live link:** _coming soon_

**Status:** the sample deal works end to end with no keys, from greeting to bilingual quotation. Live voice works with a Sarvam key and an LLM key.

**Languages:** English, Hindi, Bengali, Punjabi, Marathi and Kannada. The Punjabi, Marathi and Kannada wording still needs native-speaker review.

## Run it

With Docker running:

```
docker compose up
```

Open http://localhost:3000. No API keys and no `.env` file are needed. After changing code or pulling updates, use `docker compose up --build`.

## What works without keys

- **The sample deal.** Press "Try the sample deal" and then whichever talk button is highlighted. The words are scripted; the questions, floor warning, read-back and totals come from the real deal engine. It uses your browser's own Hindi and Bengali voices where it has them, and shows text where it does not.
- The split call screen, language pickers and Settings.
- `GET /api/health`, which reports which keys are present (true/false only).
- Voice routes return `{ "error": "KEY_NOT_SET" }` instead of crashing.

## Add keys

**In the app:** open Settings and paste your keys. They stay in your browser's localStorage and are sent only to this app's own API routes.

**On the server:** copy `.env.example` to `.env`, fill it in, and restart with `docker compose up`.

| Variable | Purpose |
|---|---|
| `SARVAM_API_KEY` | Speech-to-text and text-to-speech |
| `SARVAM_STT_MODEL` | Optional. Transcription model (default `saaras:v4`) |
| `SARVAM_TTS_MODEL`, `SARVAM_TTS_SPEAKER` | Optional. Voice model (default `bulbul:v3`) and speaker |
| `LLM_PROVIDER` | `gemini`, `openai` or `anthropic`. Optional if the key shows whose it is |
| `LLM_API_KEY` | Key for that provider |
| `LLM_MODEL` | Model name. Optional for Gemini (default `gemini-3.5-flash-lite`) |
| `MAX_TURNS_PER_SESSION` | Live turns per browser session (default 40) |

Server keys are used first. The LLM provider, key and model are always taken together from one place.

## Develop

```
npm install
npm run dev
npm test
npm run sarvam:check   # with keys in .env: one real Sarvam call
```

Needs Node 20.9 or newer. Built with Next.js, TypeScript and Tailwind CSS. Noto Sans fonts are bundled.
