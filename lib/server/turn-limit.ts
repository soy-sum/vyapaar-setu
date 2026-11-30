const DEFAULT_MAX_TURNS = 40;
/** A turn is speech-to-text + translate-extract + speech, with room for the read-backs and retries. */
const MAX_CALLS_PER_TURN = 14;
const SESSION_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_SESSIONS = 5000;

interface Session {
  turns: Map<string, number>;
  lastSeen: number;
}

// In memory and per server process: a simple cost guard, not abuse protection.
// Kept on globalThis so all route bundles share one counter.
const store = globalThis as typeof globalThis & { __turnSessions?: Map<string, Session> };
const sessions = (store.__turnSessions ??= new Map());

export function maxTurns(): number {
  const parsed = Number(process.env.MAX_TURNS_PER_SESSION);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_TURNS;
}

/** Calls that share a turn id count as one turn. Returns false once the limit is reached. */
export function takeTurn(sessionId: string, turnId: string, now = Date.now()): boolean {
  let session = sessions.get(sessionId);
  if (session && now - session.lastSeen > SESSION_TTL_MS) session = undefined;
  if (!session) session = { turns: new Map(), lastSeen: now };

  // A refused call does not extend the session, so the limit does lift in the end.
  const calls = session.turns.get(turnId) ?? 0;
  if (calls === 0 && session.turns.size >= maxTurns()) return false;
  if (calls >= MAX_CALLS_PER_TURN) return false;

  // Re-inserting keeps the map ordered by last use, so the first entry is the oldest.
  session.lastSeen = now;
  sessions.delete(sessionId);
  sessions.set(sessionId, session);
  if (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value!);
  session.turns.set(turnId, calls + 1);
  return true;
}
