import { useCallback, useState } from 'react';
import { Bookmark, Play, X } from 'lucide-react';
import { getDiscoverBook } from '@/app/discover-reads';
import { useDiscoverMembership } from '@/hooks/useData';
import type { DiscoverBookDetails } from '@/domain/discover';
import { Modal } from '@/shared/ui';
import { DiscoverCover } from './DiscoverArtwork';
import { DiscoverNotice } from './DiscoverResults';
import { BookMetadata } from './FeaturedDiscover';
import { useDiscoverRead } from './useDiscoverRead';

function DetailContent({ book, onRead }: { book: DiscoverBookDetails; onRead: (id: string) => void }) {
  const membership = useDiscoverMembership(book);
  const [saved, setSaved] = useState(book.isSaved);
  const [saveError, setSaveError] = useState(false);

  async function toggleSave() {
    setSaveError(false);
    try {
      await membership.setSaved(!saved);
      setSaved(!saved);
    } catch {
      setSaveError(true);
    }
  }

  return (
    <div className="discover-details-content">
      <DiscoverCover book={book} eager />
      <div>
        <h3>{book.title}</h3>
        {book.author && <p className="discover-feature-author">{book.author}</p>}
        <BookMetadata book={book} />
        {book.summary && <p className="discover-details-summary">{book.summary}</p>}
        <div className="discover-actions">
          <button type="button" className="discover-primary" onClick={() => onRead(book.id)}>
            <Play size={16} aria-hidden="true" /> Read now
          </button>
          {book.canSave && (
            <button type="button" className="discover-text-button" disabled={membership.busy} onClick={() => void toggleSave()}>
              <Bookmark size={16} aria-hidden="true" /> {saved ? 'Remove from My Library' : 'Save to My Library'}
            </button>
          )}
        </div>
        {saveError && <p role="alert">Could not update My Library. Please try again.</p>}
      </div>
    </div>
  );
}

export function DiscoverDetails({ id, onClose, onRead }: {
  id: string;
  onClose: () => void;
  onRead: (id: string) => void;
}) {
  const read = useCallback((signal: AbortSignal) => getDiscoverBook(id, signal), [id]);
  const { state, retry } = useDiscoverRead(read);
  return (
    <Modal label="Book details" className="discover-dialog" onClose={onClose}>
      <section className="discover-details" onClick={event => event.stopPropagation()}>
        <header>
          <h2>Book details</h2>
          <button type="button" className="discover-close" aria-label="Close book details" onClick={onClose}><X size={21} aria-hidden="true" /></button>
        </header>
        {state.status === 'loading' && <DiscoverNotice>Loading book details…</DiscoverNotice>}
        {state.status === 'error' && <DiscoverNotice retry={retry}>Could not load book details.</DiscoverNotice>}
        {state.status === 'success' && (state.data
          ? <DetailContent book={state.data} onRead={onRead} />
          : <DiscoverNotice>This book is unavailable in Discover.</DiscoverNotice>)}
      </section>
    </Modal>
  );
}
