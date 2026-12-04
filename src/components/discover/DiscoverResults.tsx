import { DiscoverMembershipState } from './discover-membership-state';
import { useContext, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { listDiscoverBooks, listDiscoverHomeRails } from '@/app/discover-reads';
import { discoverQuery, type DiscoverBook, type DiscoverCursor, type DiscoverFilters } from '@/domain/discover';
import { DiscoverCover } from './DiscoverArtwork';
import { DiscoverSaveButton } from './DiscoverSaveButton';
import { DiscoverRail } from './DiscoverRail';
import { useDiscoverTooltip } from './useDiscoverTooltip';
import { useDiscoverRead } from './useDiscoverRead';

export function DiscoverNotice({ children, retry }: { children: string; retry?: () => void }) {
  return (
    <div className="discover-notice" role={retry ? 'alert' : 'status'}>
      <span>{children}</span>
      {retry && <button type="button" className="discover-text-button app-action-secondary" onClick={retry}>Try again</button>}
    </div>
  );
}

function BookCard({ book, onDetails, onRead }: { book: DiscoverBook; onRead: (id: string) => void; onDetails: (id: string) => void }) {
  const { started, percent } = useContext(DiscoverMembershipState);
  const progress = percent(book);
  const details = useDiscoverTooltip('Show details');
  return (
    <article className="discover-book-card">
      <button type="button" className="discover-book-open" {...details.trigger}
        onClick={() => { details.trigger.onClick(); onDetails(book.id); }}>
        <DiscoverCover book={book} />
        <span className="discover-book-copy">
          <strong>{book.title}</strong>
          {book.author && <span className="discover-book-author">{book.author}</span>}
          <span className="discover-book-meta">
            {book.category && <b>{book.category}</b>}
            {book.category && !!book.readingTime && <span aria-hidden="true"> · </span>}
            {!!book.readingTime && <span>{book.readingTime} min</span>}
          </span>
        </span>
      </button>
      {details.tooltip}
      <DiscoverSaveButton book={book} compact />
      <button type="button" className="discover-book-read"
        style={{ '--reading-progress': `${progress ?? 0}%` } as CSSProperties}
        onClick={() => onRead(book.id)}>
        {started.has(book.id) ? 'Continue Reading' : 'Read Now'}
        {progress !== undefined && <span>{progress}%</span>}
      </button>
    </article>
  );
}

export function DiscoverHomeRails({ onDetails, onRead }: { onRead: (id: string) => void; onDetails: (id: string) => void }) {
  const { state, retry } = useDiscoverRead(listDiscoverHomeRails);
  if (state.status === 'loading') return <DiscoverNotice>Loading more Discover collections…</DiscoverNotice>;
  if (state.status === 'error') return <DiscoverNotice retry={retry}>Could not load Discover collections.</DiscoverNotice>;
  return state.data.map(rail => (
    <DiscoverRail key={rail.key} id={`discover-rail-${rail.key}`} title={rail.title}>
      {rail.books.map(book => <BookCard key={book.id} book={book} onRead={onRead} onDetails={onDetails} />)}
    </DiscoverRail>
  ));
}

function BookRail({ title, filters, initial, onDetails, onRead }: {
  title: string;
  filters: DiscoverFilters;
  initial: { books: DiscoverBook[]; next: DiscoverCursor | null };
  onRead: (id: string) => void; onDetails: (id: string) => void;
}) {
  const [page, setPage] = useState(initial);
  const [appendState, setAppendState] = useState<'idle' | 'loading' | 'error'>('idle');
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);

  async function loadMore() {
    if (request.current || !page.next) return;
    const controller = new AbortController();
    request.current = controller;
    setAppendState('loading');
    try {
      const next = await listDiscoverBooks(filters, controller.signal, page.next);
      if (controller.signal.aborted) return;
      const ids = new Set(page.books.map(book => book.id));
      setPage({ books: [...page.books, ...next.books.filter(book => !ids.has(book.id))], next: next.next });
      setAppendState('idle');
    } catch {
      if (!controller.signal.aborted) setAppendState('error');
    } finally {
      request.current = undefined;
    }
  }

  return (
    <DiscoverRail id="discover-books" title={title}>
      {page.books.map(book => <BookCard key={book.id} book={book} onRead={onRead} onDetails={onDetails} />)}
      {(page.next || appendState === 'error') && (
        <div className="discover-more">
          {appendState === 'error' && <p role="alert">Could not load more books.</p>}
          <button type="button" className="discover-text-button app-action-secondary" disabled={appendState === 'loading'} onClick={() => void loadMore()}>
            {appendState === 'loading' ? 'Loading more books…' : appendState === 'error' ? 'Try again' : 'Load more books'}
          </button>
        </div>
      )}
    </DiscoverRail>
  );
}

export function DiscoverResults({ filters, onDetails, onRead }: { filters: DiscoverFilters; onRead: (id: string) => void; onDetails: (id: string) => void }) {
  const read = useCallback((signal: AbortSignal) => listDiscoverBooks(filters, signal), [filters]);
  const { state, retry } = useDiscoverRead(read);
  const title = discoverQuery(filters) ? 'Discover results' : 'Recently added';
  if (state.status === 'success' && state.data.books.length) {
    return <BookRail title={title} filters={filters} initial={state.data} onRead={onRead} onDetails={onDetails} />;
  }
  return <section className="discover-band" aria-labelledby="discover-books-heading">
    <h2 id="discover-books-heading">{title}</h2>
    {state.status === 'loading' && <DiscoverNotice>Finding books…</DiscoverNotice>}
    {state.status === 'error' && <DiscoverNotice retry={retry}>Could not load Discover books.</DiscoverNotice>}
    {state.status === 'success' && <DiscoverNotice>No shared books match these filters.</DiscoverNotice>}
  </section>;
}
