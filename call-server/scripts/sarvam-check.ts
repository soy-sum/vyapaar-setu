// Checks Sarvam at telephone quality without a phone: Bulbul speaks a Hindi sentence at
// 8 kHz (streaming), then realtime speech-to-text transcribes it. Prints timings, never the key.
//   npm run sarvam:check                      Hindi, transcribed as Hindi
//   npm run sarvam:check -- bn-IN auto        Bengali, transcribed with language "auto" (the buyer's opening)
import { loadEnvFile, setting } from "../src/config.js";
import { consoleLog } from "../src/log.js";
import { SarvamStt } from "../src/sarvam/stt.js";
import { SarvamTtsStream } from "../src/sarvam/tts.js";

loadEnvFile();
const key = setting("SARVAM_API_KEY");
if (!key) {
  console.error("SARVAM_API_KEY is not set");
  process.exit(1);
}
const [speakIn = "hi-IN", hearIn = speakIn] = process.argv.slice(2);
const SENTENCES: Record<string, string> = {
  "hi-IN": "पचास बॉक्स, चौदह सौ अस्सी रुपये प्रति बॉक्स।",
  "bn-IN": process.env.CHECK_TEXT ?? "হ্যাঁ, বাংলায় কথা বলুন।",
  "en-IN": "Yes, English please.",
};
const sentence = SENTENCES[speakIn] ?? SENTENCES["hi-IN"];
const tts = new SarvamTtsStream(key, speakIn, consoleLog);
const t0 = Date.now();
let first = 0;
const parts: Buffer[] = [];
await tts.speak(sentence, (bytes) => {
  if (!first) first = Date.now() - t0;
  parts.push(bytes);
});
const audio = Buffer.concat(parts);
console.log(JSON.stringify({ tts: { firstAudioMs: first, totalMs: Date.now() - t0, seconds: audio.length / 16000 } }));
const t1 = Date.now();
await tts.speak("नमस्ते।", () => {}).then(() => console.log(JSON.stringify({ ttsWarmSecondSentenceMs: Date.now() - t1 })));
tts.close();

const text = await new Promise<string>((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error("no transcript in 15 s")), 15_000);
  let sentAt = 0;
  const stt = new SarvamStt(key, hearIn, {
    onSpeechEnd: () => console.log(JSON.stringify({ sttSpeechEndAfterAudioMs: Date.now() - sentAt })),
    onFinal: (t) => {
      console.log(JSON.stringify({ sttFinalAfterAudioMs: Date.now() - sentAt }));
      clearTimeout(timeout);
      stt.close();
      resolve(t);
    },
    onError: (code, fatal) => fatal && reject(new Error(code)),
  }, consoleLog);
  stt.open();
  // Send in real time (100 ms chunks), then 1.5 s of silence so the pause is detected.
  const padded = Buffer.concat([audio, Buffer.alloc(24_000)]);
  let at = 0;
  const timer = setInterval(() => {
    stt.send(padded.subarray(at, at + 1600));
    at += 1600;
    if (at >= audio.length && !sentAt) sentAt = Date.now();
    if (at >= padded.length) clearInterval(timer);
  }, 100);
});
console.log(JSON.stringify({ spoken: sentence, heard: text }));
