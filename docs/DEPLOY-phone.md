# Hosting the phone-call app (13 Dec)

Two Render services from the branch `phone-call`, in Singapore, described in `render-phone.yaml`.
The live browser demo (`render.yaml`, service `vyapaar-setu`) is a separate service and is not
touched. Keys are typed into Render only: the repository is public.

| Service | What | Plan |
|---|---|---|
| `vyapaar-setu-calls` | Call server: Exotel audio, Sarvam, Gemini, WhatsApp, bills. Exactly 1 instance, always on, health check `/health`, waits up to 300 s for live calls when restarted. | Starter |
| `vyapaar-setu-app` | The seller's app (Next.js, the same Docker image as the live link). | Starter |

Starter is a paid plan, billed by Render per service.

## Steps

1. Render dashboard → **New** → **Blueprint**.
2. Connect the GitHub repository `soy-sum/vyapaar-setu` (it is already connected for the live link).
3. **Branch**: `phone-call`. **Blueprint file path**: `render-phone.yaml`.
4. Render lists the two services and asks for every setting below. Fill them in, then **Apply**.
   The first build takes a few minutes.
5. When `vyapaar-setu-calls` is live, copy its address (e.g. `https://vyapaar-setu-calls.onrender.com`)
   into `CALL_SERVER_URL` of `vyapaar-setu-app` (no slash at the end) and save: it redeploys.
6. Paste the two addresses below into Exotel and Twilio.
7. On your laptop: `npm run preflight -- --url https://<call server address>`. Everything should be green.

## Settings

**`vyapaar-setu-calls`** (copy the values from `call-server/.env`):

`WEBHOOK_SECRET`, `EXOTEL_SID`, `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `EXOTEL_SUBDOMAIN`, `EXOPHONE`,
`EXOTEL_APP_ID`, `SARVAM_API_KEY`, `GEMINI_API_KEY`, `INTERPRETER_MODEL` (`gemini-3.5-flash-lite`),
`INTERPRETER_BACKUP_MODEL` (`gemini-flash-lite-latest`), `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
`WHATSAPP_PROVIDER` (`twilio`), `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`.
`PUBLIC_HOST`: leave empty; the service uses its own Render address.

**`vyapaar-setu-app`** (copy from `.env`):

`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `WEBHOOK_SECRET` (the same as the call server's),
`CALL_SERVER_URL` (step 5), `SETU_PASSCODE` (choose one: the app is public),
and optionally for the browser demo's live voice `SARVAM_API_KEY`, `LLM_API_KEY`, `LLM_PROVIDER`, `LLM_MODEL`.

## Addresses to paste (once; they do not change)

- **Exotel** (App Bazaar → flow → Voicebot applet URL):
  `https://<call server address>/exotel/voicebot-url?token=<WEBHOOK_SECRET>`
- **Twilio** (Messaging → Try it out → WhatsApp → Sandbox settings → When a message comes in, POST):
  `https://<call server address>/whatsapp/twilio`

## Fallback: your laptop

`npm run demo:up` starts a tunnel, the call server and the app, and prints both addresses to paste.
The tunnel's address changes whenever it restarts; the script warns loudly when that happens.
Add `-- --with-token` to see the Exotel URL with its token on your screen.

## Before every demo

- `npm run preflight` (add `-- --url https://<call server address>` for Render): settings, services,
  public health, the two webhooks, and the demo data. It never prints a key.
- In the app, **Profile → Reset demo** restores the demo profile, products and two past deals with
  the demo buyer (`DEMO_BUYER_NAME`, default Ram), and deletes all other deals.
- Both phones message the Twilio sandbox number within 24 hours of the demo.
