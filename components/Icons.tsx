import type { ReactNode } from "react";

function Icon({ className = "size-5", children }: { className?: string; children: ReactNode }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

type Props = { className?: string };

export const MicIcon = ({ className }: Props) => (
  <Icon className={className}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></Icon>
);
export const LockIcon = ({ className }: Props) => (
  <Icon className={className}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></Icon>
);
export const TickIcon = ({ className }: Props) => (
  <Icon className={className}><path d="m5 12.5 4.5 4.5L19 7.5" /></Icon>
);
export const FileIcon = ({ className }: Props) => (
  <Icon className={className}><path d="M7 3h7l4 4v14H7zM14 3v4h4" /></Icon>
);
export const PauseIcon = ({ className }: Props) => (
  <Icon className={className}><path d="M9 6v12M15 6v12" /></Icon>
);
export const ArrowIcon = ({ className, left = false }: Props & { left?: boolean }) => (
  <Icon className={className}><path d={left ? "M19 12H5m6-6-6 6 6 6" : "M5 12h14m-6-6 6 6-6 6"} /></Icon>
);
export const BridgeIcon = ({ className }: Props) => (
  <Icon className={className}><path d="M3 15c4-7 14-7 18 0M3 18h18M8 11.5V18M12 10v8M16 11.5V18" /></Icon>
);

const HEIGHTS = ["h-2.5", "h-5", "h-7", "h-4", "h-6"];

export function Waveform({ active, className = "bg-wave" }: { active: boolean; className?: string }) {
  return (
    <span aria-hidden="true" className="inline-flex h-7 items-center gap-1">
      {HEIGHTS.map((height, index) => (
        <span
          key={index}
          style={active ? { animationDelay: `${index * 120}ms` } : undefined}
          className={`w-1 rounded-full ${className} ${active ? `${height} animate-wave` : "h-1.5 opacity-50"}`}
        />
      ))}
    </span>
  );
}

export function Avatar({ party, initial, size = "size-10" }: { party: "seller" | "buyer"; initial: string; size?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-display font-semibold ${size} ${
        party === "seller" ? "bg-seller-tint text-seller" : "bg-buyer-tint text-buyer"
      }`}
    >
      {initial}
    </span>
  );
}

const CHIPS = {
  good: "border-good-edge bg-good text-good-ink",
  attention: "border-attention-edge bg-attention text-attention-ink",
  bad: "border-bad-edge bg-bad text-bad-ink",
  neutral: "border-line bg-neutral text-muted",
  heard: "border-seller-ring bg-seller-tint text-seller",
};
export type ChipTone = keyof typeof CHIPS;

export function Chip({ tone, children }: { tone: ChipTone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[13px] font-medium ${CHIPS[tone]}`}>{children}</span>
  );
}

export const PRIMARY = "min-h-11 rounded-[10px] bg-seller px-5 py-2.5 font-semibold text-white hover:bg-seller-hover active:bg-seller-hover";
export const SECONDARY = "min-h-11 rounded-[10px] border border-line bg-surface px-5 py-2.5 font-semibold text-ink hover:bg-surface-2";
