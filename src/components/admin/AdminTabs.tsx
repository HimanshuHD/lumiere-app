export function AdminTabs<T extends string>({ id, label, tabs, value, select }: {
  id: string;
  label: string;
  tabs: readonly { id: T; label: string }[];
  value: T;
  select: (value: T) => void;
}) {
  return (
    <div role="tablist" aria-label={label} className="mb-4 flex flex-wrap gap-2"
      onKeyDown={event => {
        const index = tabs.findIndex(tab => tab.id === value);
        const last = tabs.length - 1;
        const key = event.key;
        if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return;
        event.preventDefault();
        const next = tabs[key === 'Home' ? 0 : key === 'End' ? last
          : (index + (key === 'ArrowRight' ? 1 : last)) % tabs.length].id;
        select(next);
        event.currentTarget.querySelector<HTMLButtonElement>(`#${id}-tab-${next}`)?.focus();
      }}>
      {tabs.map(tab => (
        <button key={tab.id} type="button" role="tab" id={`${id}-tab-${tab.id}`}
          aria-controls={`${id}-panel-${tab.id}`} aria-selected={tab.id === value}
          tabIndex={tab.id === value ? 0 : -1} onClick={() => select(tab.id)}
          className={`${tab.id === value ? 'app-action-primary font-semibold' : 'app-action-secondary'} min-h-10 rounded-lg border px-4 text-sm`}>
          {tab.label}
        </button>
      ))}
    </div>
  );
}
