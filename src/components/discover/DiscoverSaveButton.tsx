import { useContext, useState } from 'react';
import { Bookmark, Check } from 'lucide-react';
import { canSaveDiscoverBook } from '@/app/discover-reads';
import type { DiscoverBook } from '@/domain/discover';
import { useDiscoverMembership } from '@/hooks/useData';
import { DiscoverMembershipState } from './discover-membership-state';

export function DiscoverSaveButton({ book }: { book: Pick<DiscoverBook, 'id' | 'title' | 'canSave' | 'isSaved'> }) {
  const { saved, record } = useContext(DiscoverMembershipState);
  const membership = useDiscoverMembership(book, canSaveDiscoverBook);
  const [error, setError] = useState(false);
  if (!book.canSave) return null;
  const isSaved = saved.get(book.id) ?? book.isSaved;
  const label = isSaved ? 'Remove from My Library' : 'Save to My Library';
  const Icon = isSaved ? Check : Bookmark;

  async function toggle() {
    setError(false);
    try {
      await membership.setSaved(!isSaved);
      record(book.id, !isSaved);
    } catch {
      setError(true);
    }
  }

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
