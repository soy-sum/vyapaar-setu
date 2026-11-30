"use client";

import { useEffect, useRef } from "react";
import type { Party } from "@/lib/deal/types";

export const TALK_KEYS: Record<Party, { code: string; label: string }> = {
  seller: { code: "Space", label: "Space" },
  buyer: { code: "Enter", label: "Enter" },
};

interface TalkKeys {
  /** False when the keys should do what they normally do. */
  enabled: boolean;
  down: (party: Party) => void;
  up: (party: Party) => void;
}

/** Anything that already uses Space or Enter itself keeps it. The talk buttons do not: Enter is the buyer's even on the seller's button. */
export function keepsKeys(target: EventTarget | null): boolean {
  const element = target as { closest?: (selector: string) => unknown } | null;
  if (element?.closest?.("[data-talk]")) return false;
  return Boolean(element?.closest?.("button, a, input, select, textarea, summary, dialog, [contenteditable]"));
}

/** Space talks for the seller and Enter for the buyer, held down like the buttons. */
export function useTalkKeys(keys: TalkKeys) {
  const latest = useRef(keys);
  useEffect(() => {
    latest.current = keys;
  });

  useEffect(() => {
    let held: Party | null = null;

    const partyFor = (event: KeyboardEvent) =>
      (["seller", "buyer"] as const).find((party) => TALK_KEYS[party].code === event.code || (party === "buyer" && event.code === "NumpadEnter"));

    function release() {
      if (held) latest.current.up(held);
      held = null;
    }

    function onDown(event: KeyboardEvent) {
      const party = partyFor(event);
      if (!party || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
      if (!latest.current.enabled || keepsKeys(event.target) || document.querySelector("dialog[open]")) return;
      event.preventDefault(); // Space would scroll the page.
      if (event.repeat || held) return;
      held = party;
      latest.current.down(party);
    }

    function onUp(event: KeyboardEvent) {
      const party = partyFor(event);
      // Some browsers press a focused button on key-up.
      if (party && latest.current.enabled && (event.target as Element | null)?.closest?.("[data-talk]")) event.preventDefault();
      if (held && party === held) release();
    }

    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    // Switching windows swallows the key-up, so stop recording there.
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", release);
    };
  }, []);
}
