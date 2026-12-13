// npm run preflight — one look before a demo (13 Dec). Prints green or red for each check and
// never prints a key's value (only its name). Reads .env and call-server/.env, then the shell.
//
//   npm run preflight                                  call server at https://$PUBLIC_HOST
//   npm run preflight -- --url https://calls.example   the call server's public address

import { existsSync, readFileSync } from "node:fs";

const DEMO_SELLER_ID = "00000000-0000-4000-8000-000000000001";
const OK = "\x1b[32m✓\x1b[0m";
const BAD = "\x1b[31m✗\x1b[0m";
const results = [];

function readEnvFile(path) {
  if (!existsSync(path)) return {};
  return Object.fromEntries(
    readFileSync(path, "utf8").split(/\r?\n/).map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l.trim())).filter(Boolean).map((m) => [m[1], m[2].trim()]),
  );
}
const env = { ...readEnvFile(".env"), ...readEnvFile("call-server/.env"), ...process.env };
const value = (name) => {
  const v = env[name]?.trim();
  return v && !v.startsWith("your_") ? v : undefined;
};

function report(ok, label, detail = "") {
  results.push(ok);
  console.log(`${ok ? OK : BAD} ${label}${detail ? ` — ${detail}` : ""}`);
}

async function check(label, run) {
  try {
    const detail = await run();
    report(true, label, detail);
  } catch (error) {
    report(false, label, String(error.message ?? error));
  }
}

const get = (url, init = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });

// ---- 1. Settings present (names only) -----------------------------------------------------
const REQUIRED = [
  "WEBHOOK_SECRET", "EXOTEL_SID", "EXOTEL_API_KEY", "EXOTEL_API_TOKEN", "EXOTEL_SUBDOMAIN", "EXOPHONE", "EXOTEL_APP_ID",
  "SARVAM_API_KEY", "GEMINI_API_KEY", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY",
  "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_WHATSAPP_FROM", "CALL_SERVER_URL",
];
console.log("\nSettings");
const absent = REQUIRED.filter((name) => !value(name));
report(absent.length === 0, "Required settings present", absent.length ? `missing: ${absent.join(", ")}` : `${REQUIRED.length} set`);
report(Boolean(value("SETU_PASSCODE")), "SETU_PASSCODE set (needed when the app is public)", value("SETU_PASSCODE") ? "" : "not set: fine on your laptop only");

// ---- 2. Services answer, with these keys --------------------------------------------------
console.log("\nServices");
await check("Sarvam reachable, key accepted", async () => {
  const r = await get("https://api.sarvam.ai/translate", {
    method: "POST",
    headers: { "api-subscription-key": value("SARVAM_API_KEY") ?? "", "Content-Type": "application/json" },
    body: JSON.stringify({ input: "नमस्ते", source_language_code: "hi-IN", target_language_code: "en-IN" }),
  });
  if (r.status === 401 || r.status === 403) throw new Error(`key refused (${r.status})`);
  if (r.status >= 500) throw new Error(`Sarvam answered ${r.status}`);
  return `answered ${r.status}`;
});
await check("Gemini reachable, key accepted", async () => {
  const model = (value("INTERPRETER_MODEL") ?? "gemini-3.5-flash-lite").replace(/^gemini:/, "");
  const r = await get(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`, { headers: { "x-goog-api-key": value("GEMINI_API_KEY") ?? "" } });
  if (!r.ok) throw new Error(`answered ${r.status} for ${model}`);
  return model;
});
const supabase = value("SUPABASE_URL")?.replace(/\/+$/, "");
const supabaseKey = value("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const supabaseHeaders = supabaseKey.startsWith("eyJ") ? { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` } : { apikey: supabaseKey };
const rest = async (path) => {
  const r = await get(`${supabase}/rest/v1/${path}`, { headers: supabaseHeaders });
  if (!r.ok) throw new Error(`answered ${r.status}`);
  return r.json();
};
await check("Supabase reachable, key accepted", async () => {
  await rest("sellers?select=id&limit=1");
  return "";
});
await check("Twilio reachable, account active", async () => {
  const sid = value("TWILIO_ACCOUNT_SID") ?? "";
  const r = await get(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}.json`, {
    headers: { Authorization: `Basic ${Buffer.from(`${sid}:${value("TWILIO_AUTH_TOKEN") ?? ""}`).toString("base64")}` },
  });
  if (!r.ok) throw new Error(`answered ${r.status}`);
  const account = await r.json();
  if (account.status !== "active") throw new Error(`account ${account.status}`);
  return account.type ?? "";
});

// ---- 3. The call server, from its public address ------------------------------------------
console.log("\nCall server (public address)");
const urlArg = process.argv.indexOf("--url");
const publicUrl = (urlArg > 0 ? process.argv[urlArg + 1] : value("PUBLIC_HOST") ? `https://${value("PUBLIC_HOST").replace(/^https?:\/\//, "").replace(/\/.*$/, "")}` : null)?.replace(/\/+$/, "");
if (!publicUrl) report(false, "Public address known", "set PUBLIC_HOST or pass --url https://…");
else {
  console.log(`  ${publicUrl}`);
  await check("Health OK from the public address", async () => {
    const r = await get(`${publicUrl}/health`);
    const body = await r.json().catch(() => ({}));
    const missing = [...(body.missing?.exotel ?? []), ...(body.missing?.sarvam ?? [])];
    if (!r.ok || !body.ok) throw new Error(body.draining ? "shutting down (draining)" : `answered ${r.status}`);
    if (missing.length) throw new Error(`the server is missing: ${missing.join(", ")}`);
    return `${body.liveCalls ?? 0} live call(s)`;
  });
  await check("Exotel Voicebot URL reachable", async () => {
    const r = await get(`${publicUrl}/exotel/voicebot-url`);
    if (r.status !== 403 && r.status !== 404) throw new Error(`answered ${r.status}`);
    return "answers (refuses without the token, as it should)";
  });
  await check("WhatsApp webhook reachable", async () => {
    const r = await get(`${publicUrl}/whatsapp/twilio`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "Body=preflight" });
    if (r.status === 503) throw new Error("the server has no Twilio keys");
    if (r.status !== 401) throw new Error(`answered ${r.status}`);
    return "answers (refuses unsigned messages, as it should)";
  });
}

// ---- 4. Demo data -------------------------------------------------------------------------
console.log("\nDemo data");
const demoBuyer = value("DEMO_BUYER_NAME") ?? "Ram";
await check("Profile has GSTIN and state", async () => {
  const [seller] = await rest(`sellers?id=eq.${DEMO_SELLER_ID}&select=gstin,state,business_name`);
  if (!seller) throw new Error("no seller profile");
  const gaps = ["gstin", "state", "business_name"].filter((k) => !seller[k]);
  if (gaps.length) throw new Error(`missing: ${gaps.join(", ")}`);
  return "";
});
await check("A product with an HSN code", async () => {
  const rows = await rest(`products?seller_id=eq.${DEMO_SELLER_ID}&hsn_code=not.is.null&select=id`);
  if (!rows.length) throw new Error("no product has an HSN code");
  return `${rows.length} product(s)`;
});
let buyerId = null;
await check(`Demo buyer "${demoBuyer}" has city and state`, async () => {
  const [buyer] = await rest(`buyers?seller_id=eq.${DEMO_SELLER_ID}&name=eq.${encodeURIComponent(demoBuyer)}&select=id,city,state`);
  if (!buyer) throw new Error(`no buyer named ${demoBuyer} (set DEMO_BUYER_NAME)`);
  buyerId = buyer.id;
  const gaps = ["city", "state"].filter((k) => !buyer[k]);
  if (gaps.length) throw new Error(`missing: ${gaps.join(", ")}`);
  return "";
});
await check("2 past deals with the demo buyer", async () => {
  if (!buyerId) throw new Error("no demo buyer");
  const rows = await rest(`deals?buyer_id=eq.${buyerId}&status=neq.drafting&select=id`);
  if (rows.length < 2) throw new Error(`${rows.length} found (Reset demo adds them)`);
  return `${rows.length}`;
});

const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n\x1b[31m${failed} check(s) failed.\x1b[0m\n` : "\n\x1b[32mAll checks passed. Ready to demo.\x1b[0m\n");
process.exit(failed ? 1 : 0);
