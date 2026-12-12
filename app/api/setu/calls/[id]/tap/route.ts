import { guard, invalid, readJson, withDb } from "@/lib/finale/api";
import { sendTap } from "@/lib/finale/tap";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/**
 * The seller's tap on her live card: { kind: "confirm" } at the read-back (counts exactly like
 * her spoken yes), or { kind: "skip", term } to leave a required term out.
 */
export async function POST(request: Request, { params }: Context) {
  const refused = guard(request);
  if (refused) return refused;
  const { id } = await params;
  const body = await readJson(request);
  const tap = body.kind === "pick" && typeof body.lineId === "string"
    ? ({ kind: "pick", lineId: body.lineId, ...(body.keep === true ? { keep: true } : { product: String(body.product ?? ""), sizeMm: Number(body.sizeMm) }) } as const)
    : body.kind === "confirm" ? ({ kind: "confirm", ...(typeof body.version === "number" ? { version: body.version } : {}) } as const) : body.kind === "skip" && typeof body.term === "string" ? ({ kind: "skip", term: body.term } as const) : null;
  let answer: Response | null = null;
  const result = await withDb(request, async (db) => {
    if (!tap) throw invalid("Unknown action.");
    answer = await sendTap(db, id, tap);
    return null;
  });
  return answer ?? result;
}
