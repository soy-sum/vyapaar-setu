import type { Party } from "@/lib/deal/types";
import { PEOPLE } from "@/lib/people";

/** Who is looking. "both" is the split screen. A demo only: no passwords, one browser. */
export type Viewer = Party | "both";

export const VIEWERS: { viewer: Viewer; label: string }[] = [
  { viewer: "both", label: "Both on one screen" },
  ...(["seller", "buyer"] as const).map((party) => ({ viewer: party, label: `${PEOPLE[party].name} (${party})` })),
];

/** The deal card, floor warnings and unsent quotation belong to the seller. */
export const seesSellerSide = (viewer: Viewer) => viewer !== "buyer";
