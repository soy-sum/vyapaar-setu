export interface ToastAction {
  label: string;
  onClick: () => void;
}

/** For problems that need an answer. Stays until it is acted on or dismissed. */
export function Toast({ text, actions, onClose }: { text: string; actions: ToastAction[]; onClose: () => void }) {
  return (
    <div
      role="alert"
      className="fixed inset-x-4 top-4 z-20 mx-auto flex max-w-xl flex-wrap items-center gap-3 rounded-xl border-2 border-notice-edge bg-notice px-4 py-3 text-notice-ink shadow-lg"
    >
      <p className="min-w-48 flex-1 font-semibold">{text}</p>
      {actions.map(({ label, onClick }, index) => (
        <button
          key={label}
          type="button"
          onClick={onClick}
          className={`rounded-lg px-3 py-1.5 font-semibold ${index === 0 ? "bg-ink text-white" : "border border-current"}`}
        >
          {label}
        </button>
      ))}
      <button type="button" aria-label="Dismiss" onClick={onClose} className="rounded-lg px-2 py-1 text-lg leading-none">
        ×
      </button>
    </div>
  );
}
