import { useState } from 'react';
import { Modal, useToast } from '@/shared/ui';
import { locationLabel, type LocationBookmark } from '@/domain/location-bookmarks';

export function RemoveBookmarkDialog({ bookmark, onRemove, onClose, onRemoved }: {
  bookmark: LocationBookmark;
  onRemove: (id: string) => Promise<void>;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const { showToast } = useToast();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function confirmRemoval() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      await onRemove(bookmark.id);
      onRemoved();
      showToast('Bookmark removed.');
    } catch {
      setFailed(true);
      showToast('Could not remove this bookmark. Try again.', 'error');
    } finally {
      setPending(false);
    }
  }

  return <Modal label="Remove bookmark" className="theme-scope location-bookmark-dialog"
    onClose={() => { if (!pending) onClose(); }}>
    <section className="location-bookmark-confirm" onClick={event => event.stopPropagation()} aria-busy={pending}>
      <h2>Remove bookmark?</h2>
      <p>{locationLabel(bookmark.location)} will be removed from your bookmarks.</p>
      <div className="location-bookmark-confirm-actions">
        <button type="button" data-dialog-initial-focus className="app-action-secondary" disabled={pending} onClick={onClose}>Cancel</button>
        <button type="button" className="app-action-primary" disabled={pending} onClick={() => void confirmRemoval()}>
          {pending ? 'Removing…' : failed ? 'Retry removal' : 'Remove bookmark'}
        </button>
      </div>
    </section>
  </Modal>;
}
