import { invalid, readJson, withDb } from "@/lib/finale/api";
import { cleanPhone, PHONE, readLanguage } from "@/lib/finale/db";
import { readPlace } from "@/lib/finale/place";
import { readBusiness } from "@/lib/finale/profile";

export const dynamic = "force-dynamic";

export const GET = (request: Request) => withDb(request, (db) => db.seller());

export async function PATCH(request: Request) {
  const body = await readJson(request);
  return withDb(request, async (db) => {
    const patch: { name?: string; phone?: string | null; language?: ReturnType<typeof readLanguage> & string } = {};
    if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim().slice(0, 60);
    if (typeof body.phone === "string") {
      const phone = cleanPhone(body.phone);
      if (phone && !PHONE.test(phone)) throw invalid("Phone: 10 digits, or + and country code.");
      patch.phone = phone || null;
    }
    if (body.language !== undefined) {
      const language = readLanguage(body.language);
      if (!language) throw invalid("Unknown language.");
      patch.language = language;
    }
    return db.updateSeller({ ...patch, ...readPlace(body), ...readBusiness(body) });
  });
}
