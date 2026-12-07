// Starts a deal call through the running call-server: Setu rings the seller, then the buyer.
//   npm run deal -- <seller phone> <buyer phone> [seller language] [buyer language]
//   npm run deal -- +91XXXXXXXXXX +91YYYYYYYYYY hi-IN bn-IN
// Names come from SELLER_NAME and BUYER_NAME (default Soumya and Abhinav).
import { loadEnvFile, setting } from "../src/config.js";

loadEnvFile();
const [sellerPhone, buyerPhone, sellerLanguage = "hi-IN", buyerLanguage = "bn-IN"] = process.argv.slice(2);
if (!sellerPhone || !buyerPhone) {
  console.error("Usage: npm run deal -- <seller phone> <buyer phone> [seller language] [buyer language]");
  process.exit(1);
}
const secret = setting("WEBHOOK_SECRET");
if (!secret) {
  console.error("WEBHOOK_SECRET is not set in call-server/.env");
  process.exit(1);
}
const port = Number(process.env.PORT) || 8080;
const response = await fetch(`http://localhost:${port}/calls/start`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-webhook-secret": secret },
  body: JSON.stringify({
    seller: { name: setting("SELLER_NAME") ?? "Soumya", phone: sellerPhone, language: sellerLanguage },
    buyer: { name: setting("BUYER_NAME") ?? "Abhinav", phone: buyerPhone, language: buyerLanguage },
  }),
});
const body = await response.text();
console.log(response.status, body);
const id = (JSON.parse(body) as { id?: string }).id;
if (id) console.log(`Shared record: curl -H "x-webhook-secret: <secret>" http://localhost:${port}/calls/${id}`);
