import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

let locks = 0;
let previousOverflow = '';
/** Native modal dialogs make background content inert and own the keyboard focus boundary. */
export function Modal({label, onClose, className = '', children}: {
  label: string; onClose: () => void; className?: string; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose); close.current = onClose;
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (locks++ === 0) { previousOverflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; }
    dialog.showModal();
    window.dispatchEvent(new Event('lumiere:dialog-change'));
    const initial = dialog.querySelector<HTMLElement>('[data-dialog-initial-focus]')
      ?? dialog.querySelector<HTMLElement>('h1, h2, h3') ?? dialog;
    if (initial.tabIndex < 0 && !initial.hasAttribute('tabindex')) initial.tabIndex = -1;
    initial.focus({preventScroll:true});
    const containTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.defaultPrevented) return;
      const dialogs = document.querySelectorAll('dialog[open]');
      if (dialogs[dialogs.length - 1] !== dialog) return;
      const targets = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter(element => element.getClientRects().length > 0 && !element.closest('[inert]') && element.tabIndex >= 0);
      const active = document.activeElement;
      const first = targets[0];
      const last = targets[targets.length - 1];
      if (!first || !targets.includes(active as HTMLElement) || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last ?? dialog : first ?? dialog).focus();
      }
    };
    // Focus can move to the document when a focused child, such as a notification, is removed.
    document.addEventListener('keydown', containTab);
    return () => {
      document.removeEventListener('keydown', containTab);
      dialog.close();
      window.dispatchEvent(new Event('lumiere:dialog-change'));
      if (--locks === 0) document.body.style.overflow = previousOverflow;
      const dialogs = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]')).filter(d => d !== dialog);
      const remaining = dialogs[dialogs.length - 1];
      const target = opener?.isConnected && (!remaining || remaining.contains(opener)) ? opener : remaining ?? document.querySelector<HTMLElement>('main');
      if (target) { if (!target.hasAttribute('tabindex') && target.tagName === 'MAIN') target.tabIndex = -1; target.focus({preventScroll:true}); }
    };
  }, []);
  return createPortal(<dialog ref={ref} tabIndex={-1} aria-label={label} aria-modal="true"
    className={`lumiere-modal ${className}`}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); close.current(); }}
    onClick={() => close.current()}>{children}</dialog>, document.body);
}
