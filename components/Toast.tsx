export interface ToastAction {
  label: string;
  onClick: () => void;
}

const TONES = {
  error: "border-bad-edge bg-bad text-bad-ink",
  neutral: "border-line bg-neutral text-ink",
};

interface Props {
  text: string;
  tone: keyof typeof TONES;
  actions: ToastAction[];
  onClose: () => void;
}

/** For problems that need an answer. Stays until it is acted on or dismissed. */
export function Toast({ text, tone, actions, onClose }: Props) {
  return (
    <div role="alert" className={`fixed inset-x-4 top-4 z-20 mx-auto flex max-w-xl flex-wrap items-center gap-3 rounded-xl border px-4 py-3 ${TONES[tone]}`}>
      <p className="min-w-48 flex-1 font-semibold">{text}</p>
      {actions.map(({ label, onClick }, index) => (
        <button
          key={label}
          type="button"
          onClick={onClick}
          className={`min-h-11 rounded-[10px] px-4 py-2 font-semibold ${index === 0 ? "bg-ink text-white" : "border border-current"}`}
        >
          {label}
        </button>
      ))}
      <button type="button" aria-label="Dismiss" onClick={onClose} className="min-h-11 min-w-11 rounded-[10px] text-lg leading-none">×</button>
    </div>
  );
}
