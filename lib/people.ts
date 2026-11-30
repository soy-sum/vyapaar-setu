import type { Party } from "@/lib/deal/types";

/** The two people in the demo. Names in other scripts are in LABELS. */
export const PEOPLE: Record<Party, { name: string; business: string; city: string; initial: string; role: string }> = {
  seller: { name: "Rakesh", business: "Rakesh Electrodes", city: "Ludhiana", initial: "R", role: "Seller" },
  buyer: { name: "Subhash", business: "Subhash Traders", city: "Kolkata", initial: "S", role: "Buyer" },
};
