import { guard, readJson } from "@/lib/finale/api";
import { toCallServer } from "@/lib/finale/proxy";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/**
 * The bill: { preview: true, kind?, billDate?, note?, lang? } answers with the draft PDF; without
 * preview it is sent (PDF to both on WhatsApp, deal → bill_sent with its due date).
 */
export async function POST(request: Request, { params }: Context) {
  const refused = guard(request);
  if (refused) return refused;
  const { id } = await params;
  const body = await readJson(request);
  const options = {
    ...(body.kind === "proforma" || body.kind === "estimate" ? { kind: body.kind } : {}),
    ...(typeof body.billDate === "string" ? { billDate: body.billDate } : {}),
    ...(typeof body.note === "string" ? { note: body.note.slice(0, 300) } : {}),
  };
  if (body.preview === true) return toCallServer(`/deals/${encodeURIComponent(id)}/bill/preview`, { ...options, ...(typeof body.lang === "string" ? { lang: body.lang } : {}) }, { pdf: true });
  return toCallServer(`/deals/${encodeURIComponent(id)}/bill`, options);
}
