import { BookMarked } from 'lucide-react';
import { useLocationBookmarks } from '@/hooks/useData';
import { QueryNotice } from '@/shared/ui';
import type { LocationBookmark } from '@/domain/location-bookmarks';
import { DocumentCover } from './DocumentCover';
import { LocationBookmarkList } from './LocationBookmarkList';
import './location-bookmarks.css';

export function BookmarksView({ onOpenBookmark }: {
  onOpenBookmark: (documentId: string, bookmarkId: string) => void;
}) {
  const { data, loading, error, refetch, remove } = useLocationBookmarks();
  const grouped = new Map<string, LocationBookmark[]>();
  for (const bookmark of data) {
    const group = grouped.get(bookmark.documentId);
    if (group) group.push(bookmark);
    else grouped.set(bookmark.documentId, [bookmark]);
  }

  return <section className="location-bookmarks-view" aria-labelledby="bookmarks-heading">
    <header>
      <BookMarked aria-hidden="true" size={26} />
      <div>
        <h1 id="bookmarks-heading">Bookmarks</h1>
        <p>{data.length} saved {data.length === 1 ? 'location' : 'locations'}</p>
      </div>
    </header>
    <QueryNotice error={error} retry={refetch} label="bookmarks" />
    {loading && data.length === 0 && <p className="location-bookmarks-empty" role="status">Loading bookmarks…</p>}
    {!loading && !error && data.length === 0 && <div className="location-bookmarks-empty">
      <h2>No bookmarks yet</h2>
      <p>Open a book and choose Save current location from the reader’s Bookmarks panel.</p>
    </div>}
    <div className="location-bookmark-groups">
      {[...grouped].map(([id, bookmarks]) => {
        const document = bookmarks[0].document;
        return <section className="location-bookmark-group" key={id} aria-labelledby={`bookmark-book-${id}`}>
          <div className="location-bookmark-book">
            {document && <DocumentCover document={document} className="location-bookmark-cover" />}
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
