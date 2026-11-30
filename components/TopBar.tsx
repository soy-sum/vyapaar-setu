"use client";

import { useEffect, useState, type ReactNode } from "react";
import { BridgeIcon } from "./Icons";

export function CallTimer({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const two = (value: number) => String(value).padStart(2, "0");
  return <span className="tabular-nums">Call · {two(Math.floor(seconds / 60))}:{two(seconds % 60)}</span>;
}

export function TopBar({ middle, children }: { middle?: ReactNode; children: ReactNode }) {
  return (
    <header className="flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-surface px-4 py-2 sm:px-6">
      <h1 className="flex items-center gap-2.5 font-display text-lg font-bold">
        <span className="flex size-9 items-center justify-center rounded-[10px] bg-seller text-white"><BridgeIcon className="size-6" /></span>
        Vyapaar Setu
      </h1>
      {middle && <div className="text-sm text-muted">{middle}</div>}
      <div className="flex flex-wrap items-center gap-2.5">{children}</div>
    </header>
  );
}
