import { useEffect, useId, useRef, useState } from 'react';
import { Ban, EyeOff, MoreVertical, RotateCcw, Trash2 } from 'lucide-react';
import type { CatalogEditionState } from '@/app/document-operations';

const moderationLabels = { active: 'Restore', unlisted: 'Unlist', blocked: 'Block' } as const;
const moderationIcons = { active: RotateCcw, unlisted: EyeOff, blocked: Ban };
const transitionOptions: Record<CatalogEditionState, CatalogEditionState[]> = {
  active: ['unlisted', 'blocked'],
  unlisted: ['blocked', 'active'],
  blocked: ['active'],
};

export function CatalogEditionAvailability({ state, reason }: {
  state: CatalogEditionState;
  reason?: string | null;
}) {
  const Icon = state === 'unlisted' ? EyeOff : Ban;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium capitalize catalog-status catalog-status--${state}`}>
        {state !== 'active' && <Icon aria-hidden="true" className="h-3 w-3" />}
        {state}
      </span>
      {reason && <span className="break-words text-xs text-stone-600">{reason}</span>}
    </div>
  );
}

export function CatalogRowActions({ title, current, onModerate, onDelete }: {
  title: string;
  current: CatalogEditionState;
  onModerate?: (state: CatalogEditionState) => void;
  onDelete?: () => void;
}) {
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

  const options: { label: string; Icon: typeof Trash2; action: () => void; destructive: boolean }[] = onModerate ? transitionOptions[current].map(state => ({
    label: moderationLabels[state],
    Icon: moderationIcons[state],
    action: () => onModerate(state),
    destructive: false,
  })) : [];
  if (onDelete) options.push({ label: 'Global delete', Icon: Trash2, action: onDelete, destructive: true });
  if (options.length === 0) return null;

  function renderActions(inPopover: boolean) {
    return options.map(({ label, Icon, action, destructive }) => (
      <button key={label} type="button"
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
