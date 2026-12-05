import { useReadingStatuses } from '@/hooks/useData';
import { useToast } from '@/shared/ui';
import { isReadingStatus, readingStatusLabels, type ReadingStatusAction } from '@/domain/reading-status';

export function ReadingStatusControl({ book, onSaved }: {
  book: { id: string; title: string };
  onSaved?: () => void;
}) {
  const { data, loading, error, refetch, change, pending } = useReadingStatuses();
  const { showToast } = useToast();
  const status = data.find(item => item.documentId === book.id)?.status ?? '';
  const busy = [...pending].some(key => key.startsWith(`reading-status:${book.id}:`));

  async function update(action: ReadingStatusAction) {
    try {
      await change(book.id, action);
      if (action !== 'clear') onSaved?.();
    } catch {
      showToast('Could not update the reading status. Try again.', 'error');
    }
  }

  if (error) return <button type="button" onClick={event => { event.stopPropagation(); void refetch(); }}>
    Retry loading reading status
  </button>;

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      {onSaved && status !== 'to_read' && (
        <button type="button" className="app-action-secondary rounded px-2 py-1" disabled={loading || busy}
          onClick={() => void update('to_read')}>Want to Read</button>
      )}
      <select aria-label={`Reading status for ${book.title}`} className="app-action-secondary rounded px-2 py-1"
        value={status} disabled={loading || busy} onChange={event => {
          const next = event.target.value;
          void update(isReadingStatus(next) ? next : 'clear');
        }}>
        <option value="">No status</option>
        {Object.entries(readingStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>
  );
}
