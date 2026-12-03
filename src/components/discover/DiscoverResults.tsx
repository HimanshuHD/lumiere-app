import { useCallback, useEffect, useRef, useState } from 'react';
import { listDiscoverBooks } from '@/app/discover-reads';
import { discoverQuery, type DiscoverBook, type DiscoverCursor, type DiscoverFilters } from '@/domain/discover';
import { DiscoverCover } from './DiscoverArtwork';
import { DiscoverRail } from './DiscoverRail';
import { BookMetadata } from './FeaturedDiscover';
import { useDiscoverRead } from './useDiscoverRead';

export function DiscoverNotice({ children, retry }: { children: string; retry?: () => void }) {
  return (
    <div className="discover-notice" role={retry ? 'alert' : 'status'}>
      <span>{children}</span>
      {retry && <button type="button" className="discover-text-button" onClick={retry}>Try again</button>}
    </div>
  );
}

function BookRail({ title, filters, initial, onDetails }: {
  title: string;
  filters: DiscoverFilters;
  initial: { books: DiscoverBook[]; next: DiscoverCursor | null };
  onDetails: (id: string) => void;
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
      {page.books.map(book => (
        <button key={book.id} type="button" className="discover-book-card" onClick={() => onDetails(book.id)}>
          <DiscoverCover book={book} />
          <span className="discover-book-copy">
            <strong>{book.title}</strong>
            {book.author && <span className="discover-book-author">{book.author}</span>}
            <BookMetadata book={book} />
          </span>
        </button>
      ))}
      {(page.next || appendState === 'error') && (
        <div className="discover-more">
          {appendState === 'error' && <p role="alert">Could not load more books.</p>}
          <button type="button" className="discover-text-button" disabled={appendState === 'loading'} onClick={() => void loadMore()}>
            {appendState === 'loading' ? 'Loading more books…' : appendState === 'error' ? 'Try again' : 'Load more books'}
          </button>
        </div>
      )}
    </DiscoverRail>
  );
}

export function DiscoverResults({ filters, onDetails }: { filters: DiscoverFilters; onDetails: (id: string) => void }) {
  const read = useCallback((signal: AbortSignal) => listDiscoverBooks(filters, signal), [filters]);
  const { state, retry } = useDiscoverRead(read);
  const title = discoverQuery(filters) ? 'Discover results' : 'Recently added';
  if (state.status === 'success' && state.data.books.length) {
    return <BookRail title={title} filters={filters} initial={state.data} onDetails={onDetails} />;
  }
  return <section className="discover-band" aria-labelledby="discover-books-heading">
    <h2 id="discover-books-heading">{title}</h2>
    {state.status === 'loading' && <DiscoverNotice>Finding books…</DiscoverNotice>}
    {state.status === 'error' && <DiscoverNotice retry={retry}>Could not load Discover books.</DiscoverNotice>}
    {state.status === 'success' && <DiscoverNotice>No shared books match these filters.</DiscoverNotice>}
  </section>;
}
