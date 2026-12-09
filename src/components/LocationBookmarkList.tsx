import { ArrowUpRight, Bookmark, Check, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { RemoveBookmarkDialog } from './RemoveBookmarkDialog';
import { locationLabel, type LocationBookmark } from '@/domain/location-bookmarks';

export function LocationBookmarkList({ bookmarks, onJump, onRemove, disabled = false }: {
  bookmarks: LocationBookmark[];
  onJump: (bookmark: LocationBookmark) => void;
  onRemove: (id: string) => Promise<void>;
  disabled?: boolean;
}) {
  const [selected, setSelected] = useState<LocationBookmark | null>(null);
  const [removed, setRemoved] = useState(false);

  return <>
    <span className="sr-only" role="status">{removed && 'Bookmark removed.'}</span>
    {selected && <RemoveBookmarkDialog bookmark={selected} onRemove={onRemove}
      onClose={() => setSelected(null)} onRemoved={() => { setSelected(null); setRemoved(true); }} />}
    <ul className="location-bookmark-list">
      {bookmarks.map(bookmark => {
        const label = locationLabel(bookmark.location);
        const time = new Date(bookmark.createdAt);
        return <li key={bookmark.id}>
          <div className="location-bookmark-row">
            <button type="button" className="location-bookmark-jump" disabled={disabled}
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
              onClick={() => { setRemoved(false); setSelected(bookmark); }}>
              <Trash2 aria-hidden="true" size={16} />
            </button>
          </div>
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
