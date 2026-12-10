import { guard } from "@/lib/finale/api";
import { toCallServer } from "@/lib/finale/proxy";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** A polite payment reminder to the buyer on WhatsApp, in his language (SPEC 14.8). */
export async function POST(request: Request, { params }: Context) {
  const refused = guard(request);
  if (refused) return refused;
  const { id } = await params;
  return toCallServer(`/deals/${encodeURIComponent(id)}/remind`, {});
}
