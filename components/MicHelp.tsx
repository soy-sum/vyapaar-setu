"use client";

import { useEffect, useRef } from "react";
import type { MicProblem } from "@/lib/call/recorder";

const HELP: Record<MicProblem, { title: string; steps: string[] }> = {
  denied: {
    title: "The microphone is blocked",
    steps: [
      "Select the lock or microphone icon beside the web address.",
      "Change Microphone to Allow.",
      "Select Try again. If nothing changes, reload the page.",
    ],
  },
  missing: {
    title: "No working microphone found",
    steps: [
      "Plug in or switch on a microphone.",
      "Close other apps that may be using it, such as a video call.",
      "Select Try again.",
    ],
  },
  unsupported: {
    title: "This page cannot record here",
    steps: [
      "Browsers only record on localhost or an https:// address. Check the web address.",
      "Use a current version of Chrome, Edge, Firefox or Safari.",
    ],
  },
};

interface Props {
  problem: MicProblem;
  onRetry: () => void;
  onSample: () => void;
  onClose: () => void;
}

export function MicHelp({ problem, onRetry, onSample, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { title, steps } = HELP[problem];
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="mic-title"
      className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-2xl bg-surface p-6 text-ink backdrop:bg-ink/50"
    >
      <h2 id="mic-title" className="font-display text-xl font-bold">{title}</h2>
      <ol className="mt-3 list-decimal space-y-1 pl-5">
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => dialog.current?.close()} className="rounded-[10px] px-4 py-2 text-muted underline">Close</button>
        <button type="button" onClick={onSample} className="rounded-[10px] border border-line min-h-11 px-4 py-2 font-semibold">Try the sample deal</button>
        {problem !== "unsupported" && (
          <button type="button" onClick={onRetry} className="rounded-[10px] bg-seller hover:bg-seller-hover min-h-11 px-4 py-2 font-semibold text-white">Try again</button>
        )}
      </div>
    </dialog>
  );
}
