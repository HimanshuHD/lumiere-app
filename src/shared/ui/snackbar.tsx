import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import type { ToastType } from './toast-context';

export function Snackbar({ message, type = 'success', action, onDismiss }: {
  message: string;
  type?: ToastType;
  action?: { label: string; onClick: () => void };
  onDismiss?: () => void;
}) {
  const error = type === 'error';
  const Icon = error ? AlertCircle : CheckCircle2;
  return (
    <div className={`pointer-events-auto flex max-w-full flex-wrap items-center gap-3 rounded-xl border px-4 py-3 shadow-2xl motion-safe:animate-[slideIn_0.3s_ease-out] ${error
      ? 'bg-red-50 border-red-200 text-red-700'
      : 'bg-green-50 border-green-200 text-green-700'}`}>
      <Icon aria-hidden="true" className="h-5 w-5 shrink-0" />
      <p role={error ? 'alert' : 'status'} className="min-w-0 flex-1 basis-40 text-sm font-medium">{message}</p>
      {action && <button type="button" className="rounded-md border border-current px-2 py-1 text-xs font-semibold" onClick={action.onClick}>
        {action.label}
      </button>}
      {onDismiss && <button type="button" aria-label="Dismiss notification" onClick={onDismiss}>
        <X aria-hidden="true" className="h-4 w-4" />
      </button>}
    </div>
  );
}
