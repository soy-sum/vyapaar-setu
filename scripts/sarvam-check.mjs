// First Sarvam call: speak a line, save it, and transcribe it back.
// Run: npm run sarvam:check   (reads SARVAM_API_KEY from .env)
import { createReadStream, writeFileSync } from "node:fs";
import { SarvamAIClient } from "sarvamai";

const apiSubscriptionKey = process.env.SARVAM_API_KEY;
if (!apiSubscriptionKey) throw new Error("SARVAM_API_KEY is not set in .env");

const client = new SarvamAIClient({ apiSubscriptionKey });
const language = "bn-IN";
const line = "3.15 mm-এর জন্য প্রতি বক্স ₹1,380 দেব।";
const file = "sarvam-check.mp3";

const speech = await client.textToSpeech.convert({
  text: line,
  language_code: language,
  model: "bulbul:v3",
  output_audio_codec: "mp3",
});
writeFileSync(file, Buffer.from(speech.audios[0], "base64"));
console.log("Said: ", line);
console.log("Saved:", file);

const heard = await client.speechToText.transcribe({
  file: createReadStream(file),
  model: "saaras:v4",
  mode: "transcribe",
  language_code: language,
});
console.log("Heard:", heard.transcript);
