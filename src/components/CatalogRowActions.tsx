import { Ban, EyeOff, RotateCcw, Trash2 } from 'lucide-react';
import { AdminRowActions, type AdminRowAction } from './admin/AdminRowActions';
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
  const options: AdminRowAction[] = onModerate ? transitionOptions[current].map(state => ({
    label: moderationLabels[state],
    Icon: moderationIcons[state],
    action: () => onModerate(state),
    destructive: false,
  })) : [];
  if (onDelete) options.push({ label: 'Global delete', Icon: Trash2, action: onDelete, destructive: true });
  return <AdminRowActions title={title} options={options} />;
}
