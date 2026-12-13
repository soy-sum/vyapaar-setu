// npm run demo:up — the fallback when the Render deploy is not available (13 Dec).
// Starts a cloudflared quick tunnel, the call server (told the tunnel's address) and the web app,
// then prints the two addresses to paste into Exotel and Twilio. If the tunnel drops or changes
// its address, it warns loudly: those two settings would then point nowhere.
//
//   npm run demo:up                  everything
//   npm run demo:up -- --no-web      tunnel and call server only
//   npm run demo:up -- --with-token  also print the Exotel URL with its token (your screen only)

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const args = new Set(process.argv.slice(2));
const RED = "\x1b[41m\x1b[97m\x1b[1m";
const GREEN = "\x1b[32m\x1b[1m";
const BOLD = "\x1b[1m";
const RESET = "\x1b[0m";

function cloudflaredPath() {
  if (process.env.CLOUDFLARED) return process.env.CLOUDFLARED;
  const windows = "C:\\Program Files (x86)\\cloudflared\\cloudflared.exe";
  return process.platform === "win32" && existsSync(windows) ? windows : "cloudflared";
}

/** The webhook secret, read from call-server/.env, only when asked for. Never logged otherwise. */
function webhookSecret() {
  if (!existsSync("call-server/.env")) return null;
  const line = readFileSync("call-server/.env", "utf8").split(/\r?\n/).find((l) => l.startsWith("WEBHOOK_SECRET="));
  return line ? line.slice("WEBHOOK_SECRET=".length).trim() : null;
}

const children = [];
function start(name, command, commandArgs, env = {}) {
  const child = spawn(command, commandArgs, { env: { ...process.env, ...env }, shell: process.platform === "win32" && command === "npm", stdio: ["ignore", "pipe", "pipe"] });
  children.push(child);
  const prefix = (line) => `[${name}] ${line}`;
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", (chunk) => {
      for (const line of chunk.split(/\r?\n/)) if (line.trim()) process.stdout.write(prefix(line) + "\n");
    });
  }
  child.on("exit", (code) => process.stdout.write(prefix(`stopped (${code ?? "signal"})`) + "\n"));
  return child;
}

function banner(host) {
  const token = args.has("--with-token") ? webhookSecret() : null;
  const exotel = `https://${host}/exotel/voicebot-url?token=${token ?? "<WEBHOOK_SECRET from call-server/.env>"}`;
  console.log(`\n${GREEN}==================== Setu is up ====================${RESET}`);
  console.log(`${BOLD}Paste into Exotel${RESET} (App Bazaar > flow > Voicebot applet URL):\n  ${exotel}`);
  console.log(`${BOLD}Paste into Twilio${RESET} (WhatsApp sandbox > When a message comes in, POST):\n  https://${host}/whatsapp/twilio`);
  if (!args.has("--no-web")) console.log(`${BOLD}Seller app${RESET}: http://localhost:3000/setu`);
  console.log(`Check everything: npm run preflight`);
  console.log(`${GREEN}=====================================================${RESET}\n`);
}

function alarm(message) {
  const line = "!".repeat(70);
  console.log(`\n${RED}${line}${RESET}\n${RED} TUNNEL PROBLEM: ${message} ${RESET}\n${RED} Exotel and Twilio now point to an address that no longer works.   ${RESET}\n${RED} Stop with Ctrl-C, run npm run demo:up again, and paste the new URLs. ${RESET}\n${RED}${line}${RESET}\n`);
}

let host = null;
let stopping = false;
const tunnel = spawn(cloudflaredPath(), ["tunnel", "--url", "http://localhost:8080"], { stdio: ["ignore", "pipe", "pipe"] });
children.push(tunnel);
tunnel.on("error", () => {
  console.error(`${RED} cloudflared was not found. Install it (winget install --id Cloudflare.cloudflared) or set CLOUDFLARED. ${RESET}`);
  process.exit(1);
});
for (const stream of [tunnel.stdout, tunnel.stderr]) {
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    const found = /https:\/\/([a-z0-9-]+\.trycloudflare\.com)/.exec(chunk);
    if (found && !host) {
      host = found[1];
      start("call-server", "npm", ["--prefix", "call-server", "start"], { PUBLIC_HOST: host });
      if (!args.has("--no-web")) start("web", "npm", ["run", "dev"]);
      setTimeout(() => banner(host), 4000);
    } else if (found && found[1] !== host) {
      alarm(`the tunnel got a new address (${found[1]})`);
    }
    if (/Tunnel not found|Unauthorized|failed to connect|connection terminated/i.test(chunk) && host && !stopping) alarm("the tunnel lost its connection");
  });
}
tunnel.on("exit", () => host && !stopping && alarm("the tunnel stopped"));

function stopAll() {
  stopping = true;
  for (const child of children) if (!child.killed) child.kill("SIGINT");
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGINT", stopAll);
process.on("SIGTERM", stopAll);
