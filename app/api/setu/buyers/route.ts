import { invalid, readJson, withDb } from "@/lib/finale/api";
import { cleanPhone, PHONE, readLanguage } from "@/lib/finale/db";
import { readPlace } from "@/lib/finale/place";

export const dynamic = "force-dynamic";

export const GET = (request: Request) => withDb(request, (db) => db.buyers());

export async function POST(request: Request) {
  const body = await readJson(request);
  return withDb(request, async (db) => {
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 60) : "";
    const phone = typeof body.phone === "string" ? cleanPhone(body.phone) : "";
    const language = readLanguage(body.language);
    if (!name) throw invalid("Enter the buyer's name.");
    if (!PHONE.test(phone)) throw invalid("Phone: 10 digits, or + and country code.");
    if (!language) throw invalid("Choose a language.");
    return db.addBuyer({ name, phone, language, ...readPlace(body) });
  });
}
