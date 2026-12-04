import { useContext, useEffect, useRef, useState } from 'react';
import { Bookmark, Check, Minus, Plus } from 'lucide-react';
import { canSaveDiscoverBook } from '@/app/discover-reads';
import type { DiscoverBook } from '@/domain/discover';
import { useDiscoverMembership } from '@/hooks/useData';
import { DiscoverMembershipState } from './discover-membership-state';

export function DiscoverSaveButton({ book, compact = false }: { compact?: boolean; book: Pick<DiscoverBook, 'id' | 'title' | 'canSave' | 'isSaved'> }) {
  const { saved, record } = useContext(DiscoverMembershipState);
  const membership = useDiscoverMembership(book, canSaveDiscoverBook);
  const [error, setError] = useState(false);
  const [undo, setUndo] = useState(false);
  const undoTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(undoTimer.current), []);
  if (!book.canSave) return null;
  const isSaved = saved.get(book.id) ?? book.isSaved;
  const label = isSaved ? 'Remove from My Library' : 'Add to My Library';
  const Icon = isSaved ? Check : Bookmark;

  async function toggle() {
    setError(false);
    try {
      await membership.setSaved(!isSaved);
      record(book.id, !isSaved);
      if (compact) {
        clearTimeout(undoTimer.current);
        setUndo(!isSaved);
        if (!isSaved) undoTimer.current = setTimeout(() => setUndo(false), 4000);
      }
    } catch {
      setError(true);
    }
  }

  if (compact) return (
    <div className="discover-card-membership">
      <button type="button" className="discover-card-save" data-saved={isSaved} data-undo={isSaved && undo}
        disabled={membership.busy} aria-label={isSaved && undo ? `Added to library Undo: ${book.title}` : `${isSaved ? 'Remove from library' : 'Add to Library'}: ${book.title}`}
        onClick={() => void toggle()}>
        <span className="discover-card-save-label">{isSaved && undo ? <>Added to library <u>Undo</u></> : isSaved ? 'Remove from library' : 'Add to Library'}</span>
        {isSaved && !undo && <><Check className="discover-saved-icon" size={19} aria-hidden="true" /><Minus className="discover-remove-icon" size={19} aria-hidden="true" /></>}
        {!isSaved && <Plus size={19} aria-hidden="true" />}
      </button>
      {error && <p role="alert">Could not update My Library. Please try again.</p>}
    </div>
  );

  return (
    <div className="discover-save">
      <button type="button" className="discover-text-button app-action-secondary" disabled={membership.busy}
        aria-label={`${label}: ${book.title}`} onClick={() => void toggle()}>
        <Icon size={16} aria-hidden="true" /> {label}
      </button>
      {error && <p role="alert">Could not update My Library. Please try again.</p>}
    </div>
  );
}
