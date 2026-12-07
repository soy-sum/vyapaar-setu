// HTTP + WebSocket server. Routes:
//   GET  /health                 what is configured (names only, never values)
//   GET  /exotel/voicebot-url    Exotel asks where to stream a call's audio  (token required)
//   POST /exotel/status          Exotel call status callback                 (token required)
//   POST /test/call              M1 test: ring a phone in "echo" or "sarvam" mode (token required)
//   WS   /media                  the call's audio, both ways                 (token required)

import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { WebSocketServer } from "ws";
import { EXOTEL_KEYS, KeyNotSetError, maskPhone, missing, SARVAM_KEYS, setting } from "./config.js";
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

export function createCallServer(log: Log, env: NodeJS.ProcessEnv = process.env, phone = new ExotelAdapter(log, env)) {
  const modes = new Map<string, Mode>();
  const pendingKinds = new Map<string, TestKind>();

  phone.onAudio((ref, pcm) => modes.get(refKey(ref))?.audio(pcm));
  phone.onMark((ref, name) => modes.get(refKey(ref))?.mark(name));
  phone.onDtmf((ref, digit) => log.info("dtmf", { leg: refKey(ref), digit }));
  phone.onLegEvent((ref, event) => {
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

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://local");
    try {
      if (req.method === "GET" && url.pathname === "/health") {
        return json(res, 200, { ok: true, missing: { exotel: missing(EXOTEL_KEYS, env), sarvam: missing(SARVAM_KEYS, env) }, activeLegs: modes.size });
      }
      if (url.pathname.startsWith("/exotel/") || url.pathname.startsWith("/test/")) {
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
      return json(res, 404, { error: "NOT_FOUND" });
    } catch (error) {
      if (error instanceof KeyNotSetError) return json(res, 503, { error: "KEY_NOT_SET", missing: error.names });
      if (error instanceof ExotelError) return json(res, 502, { error: error.code, status: error.status });
      log.warn("request failed", { path: url.pathname, error: String((error as Error).message ?? error) });
      return json(res, 500, { error: "SERVER_ERROR" });
    }
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1_000_000 });
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://local");
    if (url.pathname !== "/media" || !sameSecret(url.searchParams.get("token"), token())) {
      log.warn("media socket refused", { path: url.pathname });
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(req, socket, head, (ws) => {
      if (!phone.attachSocket(ws, url.searchParams.get("session") ?? "", url.searchParams.get("leg") ?? "")) ws.close(1008, "unknown call");
    });
  });

  return { server, phone };
}
