import { ArrowUpRight, Bookmark, Check, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { locationLabel, type LocationBookmark } from '@/domain/location-bookmarks';

export function LocationBookmarkList({ bookmarks, onJump, onRemove, disabled = false }: {
  bookmarks: LocationBookmark[];
  onJump: (bookmark: LocationBookmark) => void;
  onRemove: (id: string) => Promise<void>;
  disabled?: boolean;
}) {
  const [removing, setRemoving] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);

  async function remove(id: string) {
    setRemoving(id);
    setFailed(null);
    setRemoved(false);
    try {
      await onRemove(id);
      setRemoved(true);
    } catch {
      setFailed(id);
    } finally {
      setRemoving(null);
    }
  }

  return <>
    <span className="sr-only" role="status">{removed && 'Bookmark removed.'}</span>
    <ul className="location-bookmark-list">
      {bookmarks.map(bookmark => {
        const label = locationLabel(bookmark.location);
        const time = new Date(bookmark.createdAt);
        return <li key={bookmark.id}>
          <div className="location-bookmark-row">
            <button type="button" className="location-bookmark-jump" disabled={disabled || removing !== null}
              onClick={() => onJump(bookmark)} aria-label={`Open bookmark: ${label}`}>
              <Bookmark aria-hidden="true" size={15} />
              <span>
                <strong>{label}</strong>
                <time dateTime={bookmark.createdAt}>{time.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</time>
              </span>
              <ArrowUpRight aria-hidden="true" size={15} />
            </button>
            <button type="button" className="location-bookmark-remove"
              aria-label={`Remove bookmark: ${label}`} title={`Remove bookmark: ${label}`}
              disabled={removing !== null} onClick={() => void remove(bookmark.id)}>
              <Trash2 aria-hidden="true" size={16} />
            </button>
          </div>
          {failed === bookmark.id && <p role="alert" className="location-bookmark-error">
            Could not remove bookmark. <button type="button" onClick={() => void remove(bookmark.id)}>Retry</button>
          </p>}
        </li>;
      })}
    </ul>
  </>;
}

export function SaveLocationButton({ label, saved, saving, disabled, onSave }: {
  label: string;
  saved: boolean;
  saving: boolean;
  disabled: boolean;
  onSave: () => void;
}) {
  return <button type="button" className="location-bookmark-save"
    disabled={disabled || saving || saved} onClick={onSave}>
    {saved ? <Check aria-hidden="true" size={18} /> : <Bookmark aria-hidden="true" size={18} />}
    <span><strong>{saving ? 'Saving…' : saved ? 'Saved' : 'Save current location'}</strong><small>{label}</small></span>
  </button>;
}
