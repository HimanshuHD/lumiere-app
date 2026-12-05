import { CollectionNotice } from '@/shared/ui/collection-notice';
import { DiscoverMembershipState } from './discover-membership-state';
import { useContext, useCallback } from 'react';
import { Play, X } from 'lucide-react';
import { getDiscoverBook } from '@/app/discover-reads';
import type { DiscoverBookDetails } from '@/domain/discover';
import { Modal } from '@/shared/ui';
import { ReadingStatusControl } from '@/components/ReadingStatusControl';
import { DiscoverCover } from './DiscoverArtwork';
import { DiscoverSaveButton } from './DiscoverSaveButton';
import { BookMetadata } from './FeaturedDiscover';
import { useDiscoverRead } from './useDiscoverRead';

function DetailContent({ book, onRead }: { book: DiscoverBookDetails; onRead: (id: string) => void }) {
  const { started, record } = useContext(DiscoverMembershipState);
  return (
    <div className="discover-details-content">
      <DiscoverCover book={book} eager />
      <div>
        <h3>{book.title}</h3>
        {book.author && <p className="discover-feature-author">{book.author}</p>}
        <BookMetadata book={book} />
        {book.summary && <p className="discover-details-summary">{book.summary}</p>}
        <div className="discover-actions">
          <button type="button" className="discover-primary app-action-primary" onClick={() => onRead(book.id)}>
            <Play size={16} aria-hidden="true" /> {started.has(book.id) ? 'Continue Reading' : 'Read now'}
          </button>
          <DiscoverSaveButton book={book} />
          <ReadingStatusControl book={book} onSaved={() => { if (book.canSave) record(book.id, true); }} />
        </div>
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
        {state.status === 'loading' && <CollectionNotice>Loading book details…</CollectionNotice>}
        {state.status === 'error' && <CollectionNotice retry={retry}>Could not load book details.</CollectionNotice>}
        {state.status === 'success' && (state.data
          ? <DetailContent book={state.data} onRead={onRead} />
          : <CollectionNotice>This book is unavailable in Discover.</CollectionNotice>)}
      </section>
    </Modal>
  );
}
