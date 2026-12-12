import { guard, invalid, readJson } from "@/lib/finale/api";
import { toCallServer } from "@/lib/finale/proxy";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** "Retry": sends a summary or bill again that did not go out on WhatsApp. { documentId } */
export async function POST(request: Request, { params }: Context) {
  const refused = guard(request);
  if (refused) return refused;
  const { id } = await params;
  const body = await readJson(request);
  if (typeof body.documentId !== "string") return invalid("Which document?");
  return toCallServer(`/deals/${encodeURIComponent(id)}/resend`, { documentId: body.documentId });
}
