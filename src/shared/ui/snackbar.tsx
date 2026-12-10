import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import type { ToastType } from './toast-context';

export function Snackbar({ message, type = 'success', compact = false, action, onDismiss }: {
  message: string;
  type?: ToastType;
  compact?: boolean;
  action?: { label: string; onClick: () => void };
  onDismiss?: () => void;
}) {
  const error = type === 'error';
  const Icon = error ? AlertCircle : CheckCircle2;
  return (
    <div className={`pointer-events-auto flex max-w-full items-center rounded-xl border motion-safe:animate-[slideIn_0.3s_ease-out] ${compact ? 'flex-nowrap gap-2 px-3 py-2 shadow-md' : 'flex-wrap gap-3 px-4 py-3 shadow-2xl'} ${error
      ? 'bg-red-50 border-red-200 text-red-700'
      : 'bg-green-50 border-green-200 text-green-700'}`}>
      <Icon aria-hidden="true" className={compact ? 'h-3.5 w-3.5 shrink-0' : 'h-5 w-5 shrink-0'} />
      <p role={error ? 'alert' : 'status'} title={compact ? message : undefined} className={`min-w-0 flex-1 font-medium ${compact ? 'truncate text-xs' : 'basis-40 text-sm'}`}>{message}</p>
      {action && <button type="button" className="shrink-0 whitespace-nowrap rounded-md border border-current px-2 py-1 text-xs font-semibold" onClick={action.onClick}>
        {action.label}
      </button>}
      {onDismiss && <button type="button" aria-label="Dismiss notification" className="shrink-0 p-1" onClick={onDismiss}>
        <X aria-hidden="true" className="h-4 w-4" />
      </button>}
    </div>
  );
}
