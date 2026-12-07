// Rings a phone through the running call-server.
//   npm run call -- echo +91XXXXXXXXXX
//   npm run call -- sarvam +91XXXXXXXXXX
import { loadEnvFile, setting } from "../src/config.js";

loadEnvFile();
const [mode = "echo", to] = process.argv.slice(2);
if (!to) {
  console.error("Usage: npm run call -- <echo|sarvam> <phone number>");
  process.exit(1);
}
const secret = setting("WEBHOOK_SECRET");
if (!secret) {
  console.error("WEBHOOK_SECRET is not set in call-server/.env");
  process.exit(1);
}
const port = Number(process.env.PORT) || 8080;
const response = await fetch(`http://localhost:${port}/test/call`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-webhook-secret": secret },
  body: JSON.stringify({ to, mode }),
});
console.log(response.status, await response.text());
