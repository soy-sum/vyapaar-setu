// Records the sample deal's fixed lines once with Sarvam, so it has sound in every browser.
// Run: npm run sample:audio   (reads SARVAM_API_KEY from .env). Only missing clips are made.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { it } from "vitest";
import { sampleLines } from "@/lib/sample-deal/lines";

const FOLDER = "public/sample";
const MANIFEST = "lib/sample-deal/audio.json";
const SPEAKERS = { seller: "shubh", buyer: "aditya", setu: "priya" };

it("records every missing line", async () => {
  mkdirSync(FOLDER, { recursive: true });
  const manifest: Record<string, string> = {};
  const failed: string[] = [];
  for (const { text, language, voice } of sampleLines()) {
    const file = `${createHash("sha256").update(`${voice}|${language}|${text}`).digest("hex").slice(0, 16)}.mp3`;
    const path = `${FOLDER}/${file}`;
    for (let attempt = 1; !existsSync(path) && attempt <= 6; attempt++) {
      try {
        const response = await fetch("https://api.sarvam.ai/text-to-speech", {
          method: "POST",
          signal: AbortSignal.timeout(45_000),
          headers: { "api-subscription-key": process.env.SARVAM_API_KEY!, "Content-Type": "application/json" },
          body: JSON.stringify({ text, language_code: language, model: "bulbul:v3", speaker: SPEAKERS[voice], output_audio_codec: "mp3", enable_preprocessing: true }),
        });
        if (!response.ok) throw new Error(`${response.status} ${(await response.text()).slice(0, 200)}`);
        writeFileSync(path, Buffer.from(((await response.json()) as { audios: string[] }).audios[0], "base64"));
      } catch (error) {
        console.log("retry", voice, language, String(error).slice(0, 160));
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
    if (existsSync(path)) manifest[`${language}|${text}`] = file;
    else failed.push(text);
  }
  writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(Object.keys(manifest).length, "lines recorded;", failed.length, "failed", failed);
  readFileSync(MANIFEST);
}, 3_000_000);
