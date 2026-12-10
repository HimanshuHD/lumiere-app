import { useState, useCallback, useEffect, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Snackbar } from './snackbar';

import { ToastContext, type ToastType } from './toast-context';

interface Toast {
  id: number;
  message: string;
  type: ToastType;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<Element | null>(null);
  useEffect(() => {
    const update = () => { const dialogs = document.querySelectorAll('dialog[open]'); setHost(dialogs[dialogs.length - 1] ?? document.body); };
    update(); window.addEventListener('lumiere:dialog-change', update);
    return () => window.removeEventListener('lumiere:dialog-change', update);
  }, []);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const showToast = useCallback((message: string, type: ToastType = 'success') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const dismiss = (id: number) => setToasts((prev) => prev.filter((t) => t.id !== id));

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {host && createPortal(<div onClick={event => event.stopPropagation()} className="fixed inset-x-6 bottom-6 z-[100] flex flex-col items-end gap-2 pointer-events-none">
        {toasts.map(toast => <Snackbar key={toast.id} message={toast.message} type={toast.type}
          onDismiss={() => dismiss(toast.id)} />)}
      </div>, host)}
    </ToastContext.Provider>
  );
}
