// HTTP + WebSocket server. Routes:
//   GET  /health                 what is configured (names only, never values)
//   GET  /exotel/voicebot-url    Exotel asks where to stream a call's audio  (token required)
//   POST /exotel/status          Exotel call status callback                 (token required)
//   POST /test/call              M1 test: ring a phone in "echo" or "sarvam" mode (token required)
//   POST /calls/start            ring the seller, then the buyer, and relay (token required):
//                                { buyerId } loads both and the catalogue from Supabase (M5), or
//                                { seller, buyer } with name, phone, language (no database)
//   GET  /calls/:id              a deal call's phase and shared record (token required)
//   POST /calls/:id/confirm      the seller tapped Confirm at the read-back (token required)
//   POST /calls/:id/skip         the seller skipped a required term: { term } (token required)
//   POST /calls/:id/pick         the seller picked an unmatched product: { lineId, product, sizeMm } or { lineId, keep: true }
//   GET  /whatsapp/webhook       Meta checks the webhook (hub.verify_token = WHATSAPP_VERIFY_TOKEN)
//   POST /whatsapp/webhook       the buyer's button taps, Meta (signed with WHATSAPP_APP_SECRET)
//   POST /whatsapp/twilio        the buyer's text reply, Twilio sandbox (signed with TWILIO_AUTH_TOKEN)
//   POST /deals/:id/bill/preview the draft bill as a PDF: { kind?, billDate?, note?, lang? } (token required)
//   POST /deals/:id/bill         send the bill: { kind?, billDate?, note? } (token required)
//   POST /deals/:id/remind       a payment reminder to the buyer on WhatsApp (token required)
//   POST /deals/:id/resend       send a summary or bill again that did not go out: { documentId } (token required)
//   WS   /browser/<join token>   app-to-phone: the seller's browser is her side of the call
//   WS   /media                  the call's audio, both ways                 (token required)

import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { WebSocketServer } from "ws";
import { isLanguageCode } from "@/lib/languages";
import { CallSession, type Person } from "./call/session.js";
import { SarvamSpeech, type Speech } from "./call/speech.js";
import { LlmProvider } from "@/lib/providers/llm";
import type { Interpreter } from "./call/deal-desk.js";
import { backupAfterMs, modelsFromEnv, RacingInterpreter } from "./call/race.js";
import { warmUp } from "./connections.js";
import { CallRecorder, dealForCall, loadParties, StartError, type DealContext } from "./calls.js";
import type { DealSetup } from "./call/deal-desk.js";
import { ALL_TERM_NAMES, phoneRules } from "@/lib/deal/state";
import { BrowserLegs, TelephonyRouter } from "./browser/legs.js";
import { isOpen } from "./call/coordinator.js";
import type { SessionDeps, SessionHooks } from "./call/session.js";
import { streamTranslation } from "./call/fast-translate.js";
import { Db, dbConfig, DbError, DEMO_SELLER_ID } from "@/lib/finale/db";
import type { Floors, TermName } from "@/lib/deal/types";
import { deliverQuotation } from "./quotation/send.js";
import { billPdf } from "./quotation/pdf.js";
import { DealActionError, draftBill, remind, sendBill, type BillOptions } from "./deals/bill.js";
import type { BillKind } from "@/lib/finale/bill";
import { InboundOnce } from "./deals/inbound.js";
import { resendDocument } from "./deals/resend.js";
import { buttonReplies, handleReply, handleTextReply, validSignature } from "./deals/replies.js";
import { messengerFromEnv, type Messenger } from "./messaging/messenger.js";
import { twilioConfig, validTwilioSignature } from "./messaging/twilio.js";
import { EXOTEL_KEYS, hostOnly, KeyNotSetError, maskPhone, missing, requireSettings, SARVAM_KEYS, setting } from "./config.js";
import { ExotelAdapter, ExotelError } from "./exotel/adapter.js";
import type { Log } from "./log.js";
import { EchoMode } from "./modes/echo.js";
import { SarvamTestMode } from "./modes/sarvam-test.js";
import { refKey, type LegRef } from "./telephony.js";

interface Mode {
  audio(pcm: Int16Array): void;
  mark(name: string): void;
  connected?(): void;
  close(): void;
}

type TestKind = "echo" | "sarvam";

/**
 * The token on an audio-socket address: /media/<token> (what we hand Exotel), or the older
 * /media?token=… form. null for any other path.
 */
export function mediaToken(url: URL): string | null {
  if (url.pathname.startsWith("/media/")) {
    try {
      return decodeURIComponent(url.pathname.slice("/media/".length));
    } catch {
      return null;
    }
  }
  return url.pathname === "/media" ? url.searchParams.get("token") : null;
}

/** Compares secrets without leaking their length or content through timing. */
export function sameSecret(given: string | null | undefined, expected: string | undefined): boolean {
  if (!given || !expected) return false;
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage, limit = 64_000): Promise<string> {
  let size = 0;
  const parts: Buffer[] = [];
  for await (const part of req) {
    size += (part as Buffer).length;
    if (size > limit) throw new Error("TOO_LARGE");
    parts.push(part as Buffer);
  }
  return Buffer.concat(parts).toString("utf8");
}

/** Exotel may send JSON or form fields; tests send JSON. */
export function parseFields(body: string, contentType = ""): Record<string, string> {
  if (contentType.includes("json") || body.trimStart().startsWith("{")) {
    try {
      const parsed = JSON.parse(body) as Record<string, unknown>;
      return Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
    } catch {
      return {};
    }
  }
  if (contentType.includes("multipart/form-data")) {
    const boundary = /boundary=([^;]+)/.exec(contentType)?.[1];
    if (!boundary) return {};
    const fields: Record<string, string> = {};
    for (const part of body.split(`--${boundary}`)) {
      const match = /name="([^"]+)"\r?\n\r?\n([\s\S]*?)\r?\n?$/.exec(part);
      if (match) fields[match[1]] = match[2].replace(/\r?\n$/, "");
    }
    return fields;
  }
  return Object.fromEntries(new URLSearchParams(body));
}

export interface ServerOptions {
  /** Stand-ins for tests; by default they are built from the environment when a call starts. */
  speech?: Speech;
  interpreter?: Interpreter;
  /** null = no database even if configured (tests). */
  db?: Db | null;
  whatsapp?: Messenger | null;
  /** Stand-in for the fast path's streamed translation (tests). */
  fastTranslate?: SessionDeps["fastTranslate"];
  /** How long an app call waits for the seller's browser to join (tests shorten it). */
  joinTimeoutMs?: number;
}

const PHONE = /^\+?\d{10,13}$/;

/** Reads one side of a /calls/start body; null if it is not usable. */
export function readPerson(value: unknown, fallbackLanguage: string, phoneOptional = false): Person | null {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const phone = typeof v.phone === "string" ? v.phone.replace(/[\s-]/g, "") : "";
  const name = typeof v.name === "string" ? v.name.trim().slice(0, 40) : "";
  const language = v.language ?? fallbackLanguage;
  if (!(PHONE.test(phone) || (phoneOptional && phone === "")) || !name || !isLanguageCode(language)) return null;
  return { name, phone, language };
}

export function createCallServer(log: Log, env: NodeJS.ProcessEnv = process.env, phone = new ExotelAdapter(log, env), options: ServerOptions = {}) {
  const modes = new Map<string, Mode>();
  const pendingKinds = new Map<string, TestKind>();
  // Calls stay in memory: this is why the server must run as exactly one instance.
  const sessions = new Map<string, CallSession>();
  let speech = options.speech;
  // App-to-phone calls put the seller's side in her browser; everything else goes to Exotel.
  const browser = new BrowserLegs(log, options.joinTimeoutMs);
  const telephony = new TelephonyRouter(phone, browser);

  telephony.onAudio((ref, pcm) => {
    const session = sessions.get(ref.sessionId);
    if (session) session.audio(ref.leg, pcm);
    else modes.get(refKey(ref))?.audio(pcm);
  });
  telephony.onMark((ref, name) => {
    const session = sessions.get(ref.sessionId);
    if (session) session.mark(ref.leg, name);
    else modes.get(refKey(ref))?.mark(name);
  });
  telephony.onDtmf((ref, digit) => {
    log.info("dtmf", { leg: refKey(ref), digit });
    sessions.get(ref.sessionId)?.dtmf(ref.leg, digit);
  });
  telephony.onLegEvent((ref, event) => {
    const session = sessions.get(ref.sessionId);
    if (session) return session.legEvent(ref.leg, event);
    const key = refKey(ref);
    if (event === "connected") {
      const kind = pendingKinds.get(key) ?? "echo";
      const mode = startMode(kind, ref);
      if (mode) {
        modes.set(key, mode);
        mode.connected?.();
      }
    } else if (event !== "answered") {
      modes.get(key)?.close();
      modes.delete(key);
      pendingKinds.delete(key);
    }
  });

  function startMode(kind: TestKind, ref: LegRef): Mode | null {
    if (kind === "echo") return new EchoMode(ref, phone, log);
    const key = setting("SARVAM_API_KEY", env);
    if (!key) {
      log.warn("sarvam mode needs SARVAM_API_KEY; falling back to echo");
      return new EchoMode(ref, phone, log);
    }
    return new SarvamTestMode(ref, phone, log, key, setting("TEST_LANGUAGE", env) ?? "hi");
  }

  const token = () => setting("WEBHOOK_SECRET", env);
  const inbound = new InboundOnce(log);
  /** Shutting down: no new calls; live ones finish (demo safety, 12 Dec). */
  let draining = false;
  /** Saving and post-call sends still running after a call ended. */
  const finishing = new Set<Promise<unknown>>();
  const liveCalls = () => [...sessions.values()].filter((s) => s.state.phase !== "ended").length;

  /**
   * Graceful shutdown: refuses new calls, then waits until every live call has ended and its
   * record and messages are saved (or until `timeoutMs`). True if nothing was cut short.
   */
  async function drain(timeoutMs = 10 * 60_000): Promise<boolean> {
    draining = true;
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      if (liveCalls() === 0 && finishing.size === 0) return true;
      await new Promise((r) => setTimeout(r, 200));
    }
    return false;
  }
  const database = () => (options.db === undefined ? (dbConfig(env) ? new Db(dbConfig(env)!) : null) : options.db);
  const whatsappClient = () => (options.whatsapp === undefined ? messengerFromEnv(env, log) : options.whatsapp);

  /**
   * Meta's webhook (SPEC 14.7, step 2). GET: the one-time check with our verify token. POST:
   * button taps, accepted only with a valid signature; answered at once, handled after.
   */
  /**
   * Twilio's WhatsApp sandbox: the buyer's text reply to the summary ("1", "haan", "2" …). Only
   * signed posts are taken; the signature covers the public URL, so PUBLIC_HOST must be the
   * address set in the sandbox. Answered at once with an empty reply, handled after.
   */
  async function twilioWebhook(req: IncomingMessage, res: ServerResponse) {
    if (req.method !== "POST") return json(res, 405, { error: "METHOD" });
    const config = twilioConfig(env);
    const host = setting("PUBLIC_HOST", env);
    if (!config || !host) return json(res, 503, { error: "KEY_NOT_SET", missing: [...(config ? [] : ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_WHATSAPP_FROM"]), ...(host ? [] : ["PUBLIC_HOST"])] });
    const fields = Object.fromEntries(new URLSearchParams(await readBody(req, 200_000)));
    if (!validTwilioSignature(`https://${hostOnly(host)}/whatsapp/twilio`, fields, req.headers["x-twilio-signature"]?.toString(), config.authToken)) {
      log.warn("twilio webhook: bad signature");
      return json(res, 401, { error: "BAD_SIGNATURE" });
    }
    res.writeHead(200, { "Content-Type": "text/xml" });
    res.end("<Response></Response>");
    log.info("whatsapp message in", { provider: "twilio", from: maskPhone((fields.From ?? "").replace(/^whatsapp:/, "")) });
    const db = database();
    if (!db || !fields.From || !fields.Body) return;
    // Twilio retries a webhook it thinks failed: each MessageSid is handled once.
    if (fields.MessageSid && !(await inbound.claim(db, "twilio", fields.MessageSid))) {
      log.info("whatsapp repeat ignored", { provider: "twilio" });
      return;
    }
    await handleTextReply({ db, whatsapp: whatsappClient(), from: fields.From, text: fields.Body, log }).catch((error) =>
      log.warn("whatsapp reply failed", { error: String((error as Error).message ?? error) }),
    );
  }

  async function whatsappWebhook(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (req.method === "GET") {
      const verify = setting("WHATSAPP_VERIFY_TOKEN", env);
      if (!verify) return json(res, 503, { error: "KEY_NOT_SET", missing: ["WHATSAPP_VERIFY_TOKEN"] });
      if (url.searchParams.get("hub.mode") !== "subscribe" || !sameSecret(url.searchParams.get("hub.verify_token"), verify)) return json(res, 403, { error: "FORBIDDEN" });
      res.writeHead(200, { "Content-Type": "text/plain" });
      return res.end(url.searchParams.get("hub.challenge") ?? "");
    }
    if (req.method !== "POST") return json(res, 405, { error: "METHOD" });
    const secret = setting("WHATSAPP_APP_SECRET", env);
    if (!secret) return json(res, 503, { error: "KEY_NOT_SET", missing: ["WHATSAPP_APP_SECRET"] });
    const raw = await readBody(req, 1_000_000);
    if (!validSignature(raw, req.headers["x-hub-signature-256"]?.toString(), secret)) {
      log.warn("whatsapp webhook: bad signature");
      return json(res, 401, { error: "BAD_SIGNATURE" });
    }
    json(res, 200, { ok: true });
    const db = database();
    let body: unknown = null;
    try {
      body = JSON.parse(raw);
    } catch {
      return;
    }
    const replies = buttonReplies(body);
    if (!db || replies.length === 0) return;
    for (const reply of replies) {
      if (!(await inbound.claim(db, "meta", reply.messageId))) {
        log.info("whatsapp repeat ignored", { provider: "meta" });
        continue;
      }
      await handleReply({ db, whatsapp: whatsappClient(), reply, log }).catch((error) => log.warn("whatsapp reply failed", { error: String((error as Error).message ?? error) }));
    }
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://local");
    try {
      if (req.method === "GET" && url.pathname === "/health") {
        return json(res, 200, { ok: !draining, draining, liveCalls: liveCalls(), missing: { exotel: missing(EXOTEL_KEYS, env), sarvam: missing(SARVAM_KEYS, env) }, activeLegs: modes.size });
      }
      if (url.pathname === "/whatsapp/webhook") return await whatsappWebhook(req, res, url);
      if (url.pathname === "/whatsapp/twilio") return await twilioWebhook(req, res);
      if (url.pathname.startsWith("/exotel/") || url.pathname.startsWith("/test/") || url.pathname.startsWith("/calls") || url.pathname.startsWith("/deals/")) {
        if (!token()) return json(res, 503, { error: "KEY_NOT_SET", missing: ["WEBHOOK_SECRET"] });
        const given = url.searchParams.get("token") ?? req.headers["x-webhook-secret"]?.toString();
        if (!sameSecret(given, token())) return json(res, 403, { error: "FORBIDDEN" });
      }
      if (req.method === "GET" && url.pathname === "/exotel/voicebot-url") {
        const answer = phone.voicebotUrl(url.searchParams);
        return answer ? json(res, 200, answer) : json(res, 404, { error: "UNKNOWN_CALL" });
      }
      if (req.method === "POST" && url.pathname === "/exotel/status") {
        phone.statusCallback(parseFields(await readBody(req), req.headers["content-type"]));
        return json(res, 200, { ok: true });
      }
      if (req.method === "POST" && url.pathname === "/test/call") {
        const { to, mode } = JSON.parse((await readBody(req)) || "{}") as { to?: string; mode?: string };
        if (!to || !/^\+?\d{10,13}$/.test(to.replace(/[\s-]/g, ""))) return json(res, 400, { error: "BAD_NUMBER" });
        const kind: TestKind = mode === "sarvam" ? "sarvam" : "echo";
        if (kind === "sarvam" && !setting("SARVAM_API_KEY", env)) return json(res, 503, { error: "KEY_NOT_SET", missing: ["SARVAM_API_KEY"] });
        const sessionId = randomUUID().slice(0, 8);
        pendingKinds.set(`${sessionId}:seller`, kind);
        const { callId } = await phone.dial(to.replace(/[\s-]/g, ""), "seller", sessionId);
        log.info("test call", { sessionId, mode: kind, to: maskPhone(to) });
        return json(res, 200, { sessionId, callId, mode: kind });
      }
      if (req.method === "POST" && url.pathname === "/calls/start" && draining) return json(res, 503, { error: "DRAINING" });
      if (req.method === "POST" && url.pathname === "/calls/start") {
        const body = JSON.parse((await readBody(req)) || "{}") as { seller?: unknown; buyer?: unknown; buyerId?: unknown; mode?: unknown; dealId?: unknown };
        // "app": the seller talks in her browser and only the buyer is phoned.
        const app = body.mode === "app";
        const db = options.db === undefined ? (dbConfig(env) ? new Db(dbConfig(env)!) : null) : options.db;
        let seller: Person | null;
        let buyer: Person | null;
        let floors: Floors | undefined;
        // Phone rules (SPEC 14.5). Without a database: freight defaults to the buyer, the place is asked.
        let dealSetup: Omit<DealSetup, "floors"> = { rules: phoneRules({ freightPaidBy: "buyer" }) };
        let returningBuyer = false;
        let dealContext: DealContext | undefined;
        let buyerId: string | null = null;
        if (typeof body.buyerId === "string") {
          if (!db) return json(res, 503, { error: "KEY_NOT_SET", missing: ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] });
          const parties = await loadParties(db, body.buyerId, undefined, { sellerPhoneOptional: app });
          ({ seller, buyer, floors, buyerId, returningBuyer } = parties);
          dealSetup = parties.setup;
          dealContext = parties.context;
        } else {
          seller = readPerson(body.seller, "hi-IN", app);
          buyer = readPerson(body.buyer, "bn-IN");
        }
        if (!seller || !buyer) return json(res, 400, { error: "BAD_PARTIES", hint: "send { buyerId }, or seller and buyer each with name, phone and a language code such as hi-IN" });
        requireSettings(EXOTEL_KEYS, env);
        const keys = requireSettings([...(options.speech ? [] : SARVAM_KEYS)], env);
        speech ??= new SarvamSpeech(keys.SARVAM_API_KEY, log);
        // The prototype's interpreter (translation plus deal terms, checked against the transcript),
        // as a race: the default model, then the backup if the default is slow or fails.
        // The fast path for turns without figures uses the default model, streamed (FAST_PATH=off disables it).
        let fastTranslate: SessionDeps["fastTranslate"] = options.fastTranslate;
        const interpreter = options.interpreter ?? (() => {
          const { primary, backup } = modelsFromEnv(env);
          if (setting("FAST_PATH", env) !== "off") fastTranslate = (input, onText, signal) => streamTranslation(primary, input, onText, signal);
          // The secure connection is set up while the phones ring, not on the first turn.
          warmUp([primary, ...(backup ? [backup] : [])], log);
          return new RacingInterpreter(
            { name: primary.model, interpreter: new LlmProvider(primary) },
            backup ? { name: backup.model, interpreter: new LlmProvider(backup) } : null,
            log,
            // 0 (the default) asks both models at once; a number of ms waits that long for the default.
            backupAfterMs(setting("INTERPRETER_BACKUP_AFTER_MS", env)),
          );
        })();
        const whatsapp = whatsappClient();
        const id = randomUUID().slice(0, 8);
        // With a database, the call gets a row first, and every line is saved as it happens.
        // The call belongs to a deal: the one asked for (continued), or a new one (SPEC 14.2).
        let recorder: CallRecorder | null = null;
        if (db && buyerId) {
          const deal = await dealForCall(db, { sellerId: DEMO_SELLER_ID, buyerId, buyerName: buyer.name, dealId: typeof body.dealId === "string" ? body.dealId : undefined });
          const call = await db.createCall({ deal_id: deal.id, seller_id: DEMO_SELLER_ID, buyer_id: buyerId, path: app ? "app" : "phone", session_id: id, status: "dialing_seller" });
          recorder = new CallRecorder(db, call, deal, log, dealContext);
        }
        const joinToken = app ? browser.register(id) : null;
        const saved = recorder?.hooks();
        const hooks: SessionHooks = {
          record: saved?.record,
          trace: saved?.trace,
          live: (view) => {
            saved?.live?.(view);
            if (app) browser.notify(id, { type: "live", view });
          },
          phase: (phase, dealPhase) => {
            saved?.phase?.(phase, dealPhase);
            const current = sessions.get(id);
            if (app && current) browser.notify(id, { type: "phase", phase, open: isOpen(current.state, "seller") });
          },
        };
        const session = new CallSession(id, seller, buyer, { phone: telephony, speech, interpreter, log, floors, dealSetup, returningBuyer, hooks, cardContext: dealContext, fastTranslate });
        sessions.set(id, session);
        session.whenEnded((reason) => {
          if (app) browser.notify(id, { type: "ended", reason });
          // Kept for an hour after it ends so its record can still be read.
          setTimeout(() => sessions.delete(id), 3_600_000).unref();
          if (recorder) {
            // Never blocks the call ending; a shutdown waits for it.
            const done = recorder.finish(session, reason, whatsapp, buyerId!).catch(() => {});
            finishing.add(done);
            void done.finally(() => finishing.delete(done));
          }
          else if (reason === "confirmed" && whatsapp) {
            void deliverQuotation({ deal: session.desk.deal, callId: randomUUID(), people: { seller: session.seller, buyer: session.buyer }, db: null, whatsapp, log }).catch((error) =>
              log.warn("quotation failed", { error: String((error as Error).message ?? error) }),
            );
          }
        });
        session.start();
        const join = joinToken ? `wss://${hostOnly(setting("PUBLIC_HOST", env)!)}/browser/${joinToken}` : null;
        return json(res, 200, { id, callId: recorder?.row.id ?? null, dealId: recorder?.deal.id ?? null, phase: session.state.phase, mode: app ? "app" : "phone", join });
      }
      const dealMatch = /^\/deals\/([\w-]+)\/(bill\/preview|bill|remind|resend)$/.exec(url.pathname);
      if (req.method === "POST" && dealMatch) {
        const db = database();
        if (!db) return json(res, 503, { error: "KEY_NOT_SET", missing: ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] });
        const body = JSON.parse((await readBody(req)) || "{}") as Record<string, unknown>;
        const options: BillOptions = {
          ...(body.kind === "proforma" || body.kind === "estimate" ? { kind: body.kind as BillKind } : {}),
          ...(typeof body.billDate === "string" ? { billDate: body.billDate } : {}),
          ...(typeof body.note === "string" ? { note: body.note } : {}),
        };
        const [, dealId, action] = dealMatch;
        if (action === "bill/preview") {
          const { bill, languages } = await draftBill(db, dealId, options);
          const language = typeof body.lang === "string" && isLanguageCode(body.lang) ? body.lang : languages.seller;
          const pdf = await billPdf(bill, language);
          res.writeHead(200, { "Content-Type": "application/pdf", "Cache-Control": "no-store", "Content-Disposition": `inline; filename="${bill.number}.pdf"` });
          return res.end(pdf);
        }
        if (action === "bill") return json(res, 200, await sendBill({ db, whatsapp: whatsappClient(), dealId, options, log }));
        if (action === "resend") {
          if (typeof body.documentId !== "string") return json(res, 400, { error: "BAD_REQUEST" });
          return json(res, 200, await resendDocument({ db, whatsapp: whatsappClient(), dealId, documentId: body.documentId, log }));
        }
        return json(res, 200, await remind({ db, whatsapp: whatsappClient(), dealId, log }));
      }
      const tapMatch = /^\/calls\/([\w-]+)\/(confirm|skip|pick)$/.exec(url.pathname);
      if (req.method === "POST" && tapMatch) {
        const session = sessions.get(tapMatch[1]);
        if (!session) return json(res, 404, { error: "UNKNOWN_CALL" });
        let refused: string | null;
        const tapBody = JSON.parse((await readBody(req)) || "{}") as { term?: unknown; version?: unknown; lineId?: unknown; product?: unknown; sizeMm?: unknown; keep?: unknown };
        if (tapMatch[2] === "confirm") refused = session.confirmBySeller(typeof tapBody.version === "number" ? tapBody.version : undefined);
        else if (tapMatch[2] === "pick") {
          const lineId = typeof tapBody.lineId === "string" ? tapBody.lineId : "";
          const choice = tapBody.keep === true ? ({ keep: true } as const) : typeof tapBody.product === "string" && typeof tapBody.sizeMm === "number" ? { product: tapBody.product, sizeMm: tapBody.sizeMm } : null;
          refused = choice ? session.pickBySeller(lineId, choice) : "NOT_UNMATCHED";
        } else {
          const { term } = tapBody;
          refused = typeof term === "string" && (ALL_TERM_NAMES as string[]).includes(term) ? session.skipBySeller(term as TermName) : "NOT_MISSING";
        }
        return refused ? json(res, 409, { error: refused }) : json(res, 200, { ok: true });
      }
      const callMatch = /^\/calls\/([\w-]+)$/.exec(url.pathname);
      if (req.method === "GET" && callMatch) {
        const session = sessions.get(callMatch[1]);
        return session ? json(res, 200, session.summary()) : json(res, 404, { error: "UNKNOWN_CALL" });
      }
      return json(res, 404, { error: "NOT_FOUND" });
    } catch (error) {
      if (error instanceof KeyNotSetError) return json(res, 503, { error: "KEY_NOT_SET", missing: error.names });
      if (error instanceof ExotelError) return json(res, 502, { error: error.code, status: error.status });
      if (error instanceof StartError) return json(res, { BUYER_NOT_FOUND: 404, DEAL_NOT_FOUND: 404, DEAL_CLOSED: 409, SELLER_PHONE_NOT_SET: 400 }[error.code], { error: error.code });
      if (error instanceof DbError) return json(res, error.code === "NOT_FOUND" ? 404 : 502, { error: error.code });
      if (error instanceof DealActionError) return json(res, 409, { error: error.code });
      if (error instanceof SyntaxError) return json(res, 400, { error: "BAD_JSON" });
      log.warn("request failed", { path: url.pathname, error: String((error as Error).message ?? error) });
      return json(res, 500, { error: "SERVER_ERROR" });
    }
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1_000_000 });
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://local");
    // The seller's browser on an app call: its own single-use token, not the webhook secret.
    if (url.pathname.startsWith("/browser/")) {
      const joinToken = url.pathname.slice("/browser/".length);
      sockets.handleUpgrade(req, socket, head, (ws) => {
        if (!browser.attach(ws, joinToken)) ws.close(1008, "unknown or used link");
      });
      return;
    }
    const given = mediaToken(url);
    if (given === null || !sameSecret(given, token())) {
      // The shape of the address only, never the token itself, so a mismatch can be diagnosed.
      log.warn("media socket refused", {
        path: url.pathname.startsWith("/media/") ? `/media/<${url.pathname.length - 7} chars>` : url.pathname,
        query: [...url.searchParams.keys()],
        tokenLength: given?.length ?? null,
        expectedLength: token()?.length ?? null,
      });
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(req, socket, head, (ws) => {
      if (!phone.attachSocket(ws, url.searchParams.get("session") ?? "", url.searchParams.get("leg") ?? "")) ws.close(1008, "unknown call");
    });
  });

  return { server, phone, sessions, browser, drain, liveCalls };
}
