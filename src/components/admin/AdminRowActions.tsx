import { useEffect, useId, useRef, useState } from 'react';
import { MoreVertical, type LucideIcon } from 'lucide-react';

export type AdminRowAction = {
  label: string;
  accessibleLabel?: string;
  Icon: LucideIcon;
  action: () => void;
  destructive?: boolean;
};

export function AdminRowActions({ title, options }: { title: string; options: AdminRowAction[] }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !wrapper.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  if (options.length === 0) return null;

  function renderActions(inPopover: boolean) {
    return options.map(({ label, accessibleLabel, Icon, action, destructive }) => (
      <button key={label} type="button" aria-label={accessibleLabel}
        className={`catalog-action ${destructive ? 'catalog-action--danger' : ''} ${inPopover ? 'w-full justify-start' : ''}`}
        onClick={() => {
          if (inPopover) {
            trigger.current?.focus();
            setOpen(false);
          }
          action();
        }}
      >
        <Icon aria-hidden="true" className="h-4 w-4 shrink-0" /> {label}
      </button>
    ));
  }

  return (
    <>
      <div className="hidden flex-wrap justify-end gap-1.5 lg:flex">{renderActions(false)}</div>
      <div ref={wrapper} className="relative inline-block lg:hidden"
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
        }}
        onKeyDown={event => {
          if (event.key !== 'Escape' || !open) return;
          event.stopPropagation();
          trigger.current?.focus();
          setOpen(false);
        }}
      >
        <button ref={trigger} type="button" aria-label={`Actions for ${title}`} aria-expanded={open}
          aria-controls={open ? menuId : undefined} className="catalog-action min-h-10 min-w-10 justify-center"
          onClick={() => setOpen(value => !value)}
        >
          <MoreVertical aria-hidden="true" className="h-5 w-5" />
        </button>
        {open && (
          <div id={menuId} role="group" aria-label={`Actions for ${title}`}
            className="absolute right-0 top-full z-10 mt-1 grid w-40 gap-1.5 rounded-xl border border-stone-200 bg-white p-1.5 text-left shadow-xl"
          >
            {renderActions(true)}
          </div>
        )}
      </div>
    </>
  );
}
