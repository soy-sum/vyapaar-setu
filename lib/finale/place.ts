// City and state from a form (server side). The state decides IGST or CGST + SGST; the buyer's
// city is the default delivery place on a call (SPEC-phone-calls 14.5).

import { invalid } from "./api";
import { isState } from "./gst";

/** Only the fields that were sent; an empty value clears it. A state must be one from the list. */
export function readPlace(body: Record<string, unknown>): { city?: string | null; state?: string | null } {
  const out: { city?: string | null; state?: string | null } = {};
  if (typeof body.city === "string") out.city = body.city.trim().slice(0, 60) || null;
  if (typeof body.state === "string") {
    const state = body.state.trim();
    if (state && !isState(state)) throw invalid("Choose a state from the list.");
    out.state = state || null;
  }
  return out;
}
