// Runs the demo deal through the real interpreter and the deal engine, as text (no phone).
// Prints what each side would hear and how long each turn took. Never prints the key.
//   npm run deal:check   (GEMINI_API_KEY in call-server/.env)
import { LlmProvider } from "@/lib/providers/llm";
import { DealDesk } from "../src/call/deal-desk.js";
import { loadEnvFile, setting } from "../src/config.js";
import type { Leg } from "../src/telephony.js";

loadEnvFile();
const key = setting("GEMINI_API_KEY");
if (!key) {
  console.error("GEMINI_API_KEY is not set");
  process.exit(1);
}
const desk = new DealDesk(
  { seller: "hi-IN", buyer: "bn-IN" },
  new LlmProvider({ provider: "gemini", apiKey: key, model: setting("GEMINI_MODEL") ?? "gemini-3.5-flash-lite" }),
);
const script: [Leg, string][] = [
  ["buyer", "৬০১৩ ইলেকট্রোড, আড়াই মিলিমিটার, পঞ্চাশ বাক্স লাগবে। রেট কত?"],
  ["seller", "रेट चौदह सौ अस्सी।"],
  ["seller", "प्रति बॉक्स।"],
  ["buyer", "চোদ্দশো টাকা করে দিন, আর তিরিশ দিনের ক্রেডিট লাগবে।"],
  ["seller", "चौदह सौ अस्सी फाइनल है। भाड़ा आपका, डिलीवरी सात दिन में।"],
  ["buyer", "ঠিক আছে, ডিল ফাইনাল করুন।"],
  ["seller", "हाँ, पक्का।"],
  ["buyer", "হ্যাঁ।"],
];
for (const [speaker, text] of script) {
  const started = Date.now();
  const result = await desk.handle(speaker, text);
  console.log(`\n${speaker}: ${text}   (${Date.now() - started} ms, deal ${desk.deal.phase})`);
  for (const o of result.outputs) console.log(`  → ${o.leg}${o.private ? " [private]" : ""}: ${"text" in o ? o.text : `(${o.phrase})`}`);
}
