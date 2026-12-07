// Times the relay translation on a few deal lines, both directions. Never prints the key.
//   npm run translate:check   (GEMINI_API_KEY in call-server/.env)
import { loadEnvFile, setting } from "../src/config.js";
import { GeminiTranslator } from "../src/call/translator.js";

loadEnvFile();
const key = setting("GEMINI_API_KEY");
if (!key) {
  console.error("GEMINI_API_KEY is not set");
  process.exit(1);
}
const translator = new GeminiTranslator(key, setting("GEMINI_MODEL"));
const lines = [
  ["hi-IN", "bn-IN", "6013 इलेक्ट्रोड, 2.5 mm, पचास बॉक्स चाहिए तो रेट चौदह सौ अस्सी प्रति बॉक्स होगा।"],
  ["bn-IN", "hi-IN", "চোদ্দশো কুড়ি টাকা করে দিন, আর তিরিশ দিনের ক্রেডিট লাগবে।"],
  ["hi-IN", "bn-IN", "भाड़ा आपका, डिलीवरी सात दिन में।"],
  ["bn-IN", "hi-IN", "ঠিক আছে, ডিল পাকা।"],
] as const;
for (const [from, to, text] of lines) {
  const t = Date.now();
  const out = await translator.translate({ text, from, to });
  console.log(JSON.stringify({ ms: Date.now() - t, from, to, text, out }));
}
