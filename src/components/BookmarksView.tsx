import { Bookmark, ListFilter, Search } from 'lucide-react';
import { useState } from 'react';
import { useLocationBookmarks } from '@/hooks/useData';
import { QueryNotice } from '@/shared/ui';
import { locationLabel, type LocationBookmark } from '@/domain/location-bookmarks';
import { DocumentCover } from './DocumentCover';
import { LocationBookmarkList } from './LocationBookmarkList';
import './location-bookmarks.css';

export function BookmarksView({ onOpenBookmark }: {
  onOpenBookmark: (documentId: string, bookmarkId: string) => void;
}) {
  const { data, loading, error, refetch, remove } = useLocationBookmarks();
  const [search, setSearch] = useState('');
  const [selectedBook, setSelectedBook] = useState('');
  const [oldestFirst, setOldestFirst] = useState(false);
  const query = search.trim().toLocaleLowerCase();
  const books = new Map(data.map(bookmark => [bookmark.documentId, bookmark.document?.title ?? 'Book unavailable']));
  const activeBook = books.has(selectedBook) ? selectedBook : '';
  const matching = data.filter(bookmark => (
    (!activeBook || activeBook === bookmark.documentId)
    && [bookmark.document?.title ?? 'Book unavailable', bookmark.document?.author, locationLabel(bookmark.location)]
      .some(value => value?.toLocaleLowerCase().includes(query))
  ));
  if (oldestFirst) matching.reverse();
  const grouped = new Map<string, LocationBookmark[]>();
  for (const bookmark of matching) {
    const group = grouped.get(bookmark.documentId);
    if (group) group.push(bookmark);
    else grouped.set(bookmark.documentId, [bookmark]);
  }

  return <section className="collection-shell location-bookmarks-view" aria-labelledby="bookmarks-heading">
    <header>
      <div className="location-bookmarks-title">
        <Bookmark aria-hidden="true" size={26} />
        <div>
          <h1 id="bookmarks-heading" className="collection-heading">Bookmarks</h1>
          <p aria-live="polite">{matching.length} {query || activeBook ? 'matching' : 'saved'} {matching.length === 1 ? 'location' : 'locations'}</p>
        </div>
      </div>
      {data.length > 0 && <div className="location-bookmark-controls" role="group" aria-label="Bookmark filters">
        <label className="location-bookmark-control location-bookmark-search">
          <Search aria-hidden="true" size={16} />
          <span className="sr-only">Search bookmarks</span>
          <input type="search" placeholder="Search bookmarks…" value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        <label className="location-bookmark-control">
          <ListFilter aria-hidden="true" size={16} />
          <span className="sr-only">Filter by book</span>
          <select value={activeBook} onChange={event => setSelectedBook(event.target.value)}>
            <option value="">All books</option>
            {[...books].sort(([, a], [, b]) => a.localeCompare(b)).map(([id, title]) => (
              <option value={id} key={id}>{title}</option>
            ))}
          </select>
        </label>
        <label className="location-bookmark-control">
          <span className="sr-only">Sort bookmarks</span>
          <select value={oldestFirst ? 'oldest' : 'recent'} onChange={event => setOldestFirst(event.target.value === 'oldest')}>
            <option value="recent">Sort: Most recent</option>
            <option value="oldest">Sort: Oldest first</option>
          </select>
        </label>
      </div>}
    </header>
    <QueryNotice error={error} retry={refetch} label="bookmarks" />
    {loading && data.length === 0 && <p className="location-bookmarks-empty" role="status">Loading bookmarks…</p>}
    {!loading && !error && matching.length === 0 && <div className="location-bookmarks-empty">
      <h2>{data.length ? 'No matching bookmarks' : 'No bookmarks yet'}</h2>
      {data.length > 0
        ? <button type="button" className="underline" onClick={() => { setSearch(''); setSelectedBook(''); }}>Clear filters</button>
        : <p>Open a book and choose Save current location from the reader’s Bookmarks panel.</p>}
    </div>}
    <div className="location-bookmark-groups">
      {[...grouped].map(([id, bookmarks]) => {
        const document = bookmarks[0].document;
        return <section className="location-bookmark-group" key={id} aria-labelledby={`bookmark-book-${id}`}>
          <div className="location-bookmark-book">
            {document && <DocumentCover document={document} className="location-bookmark-cover" alt="" />}
            <div className="min-w-0">
              <h2 id={`bookmark-book-${id}`}>{document?.title ?? 'Book unavailable'}</h2>
              {document?.author && <p>{document.author}</p>}
              {!document && <p>You can remove saved locations for this book.</p>}
            </div>
          </div>
          <LocationBookmarkList bookmarks={bookmarks} disabled={!document}
            onJump={bookmark => onOpenBookmark(id, bookmark.id)} onRemove={remove} />
        </section>;
      })}
    </div>
  </section>;
}
