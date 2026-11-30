// The seller's lowest prices. Kept in this browser only, apart from the API keys, and never sent to any server.

import { CATALOGUE } from "./catalogue";
import type { Floors } from "./deal/types";

const STORAGE_KEY = "vyapaar-setu.floors";
const UNITS = ["per_box", "per_kg"] as const;

/** Form text, by "id|unit". */
export function floorInputs(floors: Floors | null): Record<string, string> {
  return Object.fromEntries(
    CATALOGUE.flatMap(({ id }) => UNITS.flatMap((unit) => (floors?.[id]?.[unit] ? [[`${id}|${unit}`, String(floors[id][unit])]] : []))),
  );
}

/** An empty or impossible price means "use the standard one". */
export function readFloors(inputs: Record<string, string>): Floors {
  const floors: Floors = {};
  for (const { id } of CATALOGUE) {
    for (const unit of UNITS) {
      const amount = Number(inputs[`${id}|${unit}`]);
      if (Number.isFinite(amount) && amount > 0) floors[id] = { ...floors[id], [unit]: amount };
    }
  }
  return floors;
}

export function loadFloors(): Floors {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return saved && typeof saved === "object" ? readFloors(saved as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Returns false when the browser refused to store them. */
export function saveFloors(floors: Floors): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(floorInputs(floors)));
    return true;
  } catch {
    return false;
  }
}
