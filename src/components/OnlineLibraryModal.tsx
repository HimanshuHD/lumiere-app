import { useEffect, useRef } from 'react';
import { catalogBookKey } from '@/domain/catalog';
import { Modal } from '@/shared/ui';
import { CatalogImportCountdown } from './CatalogImportCountdown';
import { BookCoverImage } from './DocumentCover';
import { useCatalogController, canImportBook, getReadableFormat, type OpdsCatalog } from '@/features/catalog';
import { X, Globe, ExternalLink, BookOpen, Search, ArrowLeft, Loader2, Download, AlertCircle, BookMarked, BookPlus } from 'lucide-react';
import type { Document } from '@/domain/documents';

interface OnlineLibraryModalProps {
  open: boolean;
  allowanceText: string;
  allowanceUnavailable: boolean;
  allowanceRetryAt: number | null;
  quotaExhausted: boolean;
  refreshAllowance: () => void;
  onClose: () => void;
  onBookAdded: (document: Document) => void;
}

const OPDS_CATALOGS: OpdsCatalog[] = [
  {
    name: 'Project Gutenberg',
    url: 'https://www.gutenberg.org/ebooks/search.opds/',
    website: 'https://www.gutenberg.org/',
    description: 'Over 70,000 free public domain ebooks. The original and largest source of free ebooks, with classics from Austen, Dickens, Shakespeare, and more.',
    count: '70,000+ titles',
    accent: 'from-amber-500 to-amber-600',
  },
  {
    name: 'Standard Ebooks',
    url: 'https://standardebooks.org/feeds/atom/new-releases',
    website: 'https://standardebooks.org/ebooks',
    description: 'Carefully proofread public-domain ebooks. Browse new releases, subjects, and collections.',
    count: 'Public-domain EPUBs',
    collections: [
      { title: 'New Releases', description: 'The latest 15 ebooks from the public feed.', url: 'https://standardebooks.org/feeds/atom/new-releases' },
      { title: 'Browse by Subject', description: 'Browse genres on Standard Ebooks.', url: 'https://standardebooks.org/ebooks', external: true },
      { title: 'Themed Collections', description: 'Browse curated sets on Standard Ebooks.', url: 'https://standardebooks.org/collections', external: true },
    ],
    accent: 'from-stone-600 to-stone-700',
  },
  {
    name: 'Feedbooks',
    url: 'https://catalog.feedbooks.com/catalog/index.atom',
    website: 'https://www.feedbooks.com/',
    description: 'A mix of public domain classics and original contemporary works. Offers both free and paid titles across multiple genres.',
    count: '50,000+ titles',
    accent: 'from-blue-500 to-blue-600',
  },
  {
    name: 'ManyBooks',
    url: 'https://manybooks.net/opds',
    website: 'https://manybooks.net/',
    description: 'Over 50,000 free titles spanning fiction, non-fiction, and self-published works. Offers multiple download formats.',
    count: '50,000+ titles',
    accent: 'from-green-500 to-green-600',
  },
  {
    name: 'Internet Archive',
    url: 'https://bookserver.archive.org/catalog/',
    website: 'https://archive.org/',
    description: 'A massive digital library with millions of books, including historical texts, academic works, and out-of-print titles.',
    count: 'Millions of titles',
    accent: 'from-red-500 to-red-600',
  },
  {
    name: 'Unglue.it',
    url: 'https://unglue.it/api/opds/',
    website: 'https://unglue.it/',
    description: 'Browse openly available ebooks by subject and format.',
    count: 'OPDS catalog',
    accent: 'from-violet-500 to-violet-600',
  },
  {
    name: 'Unglue.it CC0 EPUBs',
    url: 'https://unglue.it/api/opds/epub/cc0/',
    website: 'https://unglue.it/',
    description: 'Browse EPUB editions dedicated to the public domain. Eligible files can be added to My Library.',
    count: 'CC0 · OPDS',
    accent: 'from-violet-500 to-violet-600',
  },
];

export function OnlineLibraryModal({ open, allowanceText, allowanceUnavailable, allowanceRetryAt, quotaExhausted, refreshAllowance, onClose, onBookAdded }: OnlineLibraryModalProps) {
  const { nextUrl, pageLoading, pageError, loadNextPage, statuses, checkingSources, sourceError, checkSources, loadCatalog, query, setQuery, rssFeedUrl, setRssFeedUrl, selectedCatalog, books, feedTitle, loading, checkingSecurity, error, addingBookId, turnstileContainerRef, handleShowCatalog, handleBrowseCatalog, handleAddBook, handleLoadRssFeed, handleBack, handleClose } = useCatalogController(open, onClose, onBookAdded, refreshAllowance);

  const scrollRegion = useRef<HTMLDivElement>(null);
  const pageBoundary = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = scrollRegion.current;
    const sentinel = pageBoundary.current;
    if (!open || !root || !sentinel || loading || pageLoading || pageError || !nextUrl) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) void loadNextPage();
    }, { root, rootMargin: '0px 0px 280px 0px' });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [open, loading, pageLoading, pageError, nextUrl, loadNextPage]);

  if (!open) return null;

  const filtered = query
    ? OPDS_CATALOGS.filter((c) =>
        c.name.toLowerCase().includes(query.toLowerCase()) ||
        c.description.toLowerCase().includes(query.toLowerCase())
      )
    : OPDS_CATALOGS;

  return (
    <Modal label="Online library" className="theme-scope fixed inset-0 z-50 flex items-center justify-center p-4" onClose={handleClose}>
      <div
        className="relative bg-white rounded-2xl h-[85dvh] w-full max-w-3xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header - changes based on view */}
        <div className="relative flex shrink-0 items-center justify-between border-b border-stone-200 p-6">
          <div className="flex items-center gap-3 min-w-0">
            {selectedCatalog ? (
              <button
                onClick={handleBack}
                aria-label="Back to catalogs"
                title="Back to catalogs"
                className="flex items-center text-stone-600 hover:text-stone-900 transition-colors flex-shrink-0"
              >
                <ArrowLeft aria-hidden="true" className="w-4 h-4" />
              </button>
            ) : null}
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${selectedCatalog ? selectedCatalog.accent : 'from-blue-500 to-blue-600'} flex items-center justify-center shadow-md flex-shrink-0`}>
                {selectedCatalog ? (
                  <BookMarked aria-hidden="true" className="w-5 h-5 text-white" />
                ) : (
                  <Globe aria-hidden="true" className="w-5 h-5 text-white" />
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-xl font-serif font-bold text-stone-800 truncate">
                  {selectedCatalog ? feedTitle : 'Online Library'}
                </h2>
                <p className="text-sm text-stone-600 truncate">
                  {selectedCatalog ? selectedCatalog.name : 'Browse OPDS catalogs or read an RSS feed'}
                </p>
              </div>
            </div>
          </div>
          <button
            onClick={handleClose}
            aria-label="Close online library"
            className="w-8 h-8 rounded-full bg-stone-100 hover:bg-stone-200 flex items-center justify-center transition-colors flex-shrink-0"
          >
            <X aria-hidden="true" className="w-4 h-4 text-stone-600" />
          </button>
          <div
            ref={turnstileContainerRef}
            className="absolute inset-x-0 top-full z-20 mx-auto w-fit max-w-full rounded-xl border border-stone-200 bg-white p-2 shadow-lg empty:hidden"
            aria-label="Public feed security check"
          />
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-stone-200 px-6 py-2 text-xs">
          <span className="font-medium text-stone-800">Catalog imports · rolling 24 hours</span>
          <span className="text-stone-600" role="status">{allowanceText}</span>
          {allowanceRetryAt !== null && (
            <CatalogImportCountdown key={allowanceRetryAt} retryAt={allowanceRetryAt} onExpire={refreshAllowance}
              className="text-stone-600" />
          )}
          {allowanceUnavailable && (
            <button type="button" onClick={refreshAllowance} className="font-medium text-stone-800 underline">
              Retry allowance
            </button>
          )}
        </div>

        {selectedCatalog ? (
          /* Book List View */
          <div key={selectedCatalog.url} ref={scrollRegion} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
            {selectedCatalog.collections ? (
              <section aria-label="Standard Ebooks categories" className="grid gap-3 p-4">
                {selectedCatalog.collections.map(collection => {
                  const content = (
                    <>
                      <span className="min-w-0">
                        <span className="block font-semibold text-stone-800">{collection.title}</span>
                        <span className="mt-1 block text-xs text-stone-600">{collection.description}</span>
                      </span>
                      {collection.external ? <ExternalLink aria-hidden="true" className="h-4 w-4 shrink-0" />
                        : <BookOpen aria-hidden="true" className="h-4 w-4 shrink-0" />}
                    </>
                  );
                  const className = 'flex w-full items-center justify-between gap-3 rounded-xl border border-stone-200 p-4 text-left text-sm hover:bg-stone-50';
                  return collection.external ? (
                    <a key={collection.title} className={className} href={collection.url} target="_blank" rel="noopener noreferrer">
                      {content}
                    </a>
                  ) : (
                    <button key={collection.title} className={className} type="button" onClick={() => handleBrowseCatalog({
                      name: collection.title,
                      url: collection.url,
                      website: selectedCatalog.website,
                      description: collection.description,
                      count: '',
                      accent: selectedCatalog.accent,
                    })}>
                      {content}
                    </button>
                  );
                })}
              </section>
            ) : loading ? (
              <div className="flex flex-col items-center justify-center py-20">
                <Loader2 aria-hidden="true" className="w-8 h-8 text-amber-700 animate-spin mb-3" />
                <p className="text-sm text-stone-600">
                  {checkingSecurity
                    ? 'Complete the security check to browse this feed...'
                    : `Loading feed entries from ${selectedCatalog.name}...`}
                </p>
              </div>
            ) : error ? (
              <div className="flex flex-col items-center justify-center py-20 px-6">
                <div className="w-12 h-12 rounded-full bg-red-50 flex items-center justify-center mb-4">
                  <AlertCircle aria-hidden="true" className="w-6 h-6 text-red-500" />
                </div>
                <p className="text-sm text-red-600 text-center mb-1">{error}</p>
                <p className="text-xs text-stone-600 text-center mb-4">Could not load this feed. It may be temporarily unavailable or return an unsupported format.</p>
                <button
                  onClick={() => loadCatalog(selectedCatalog)}
                  className="text-sm font-medium text-amber-700 hover:text-amber-700 transition-colors"
                >
                  Try again
                </button>
              </div>
            ) : books.length === 0 && !nextUrl ? (
              <div className="flex flex-col items-center justify-center py-20">
                <p className="text-sm text-stone-600">No feed entries found.</p>
              </div>
            ) : (
              <div className="p-4 space-y-2">
                <p className="text-xs text-stone-600 px-2 pb-2">{books.length} feed entries found</p>
                <p className="text-xs text-stone-600 px-2 pb-2">
                  {quotaExhausted
                    ? 'Daily import limit reached. You can still save editions already in the shared catalog.'
                    : 'Add an eligible edition to My Library to read it in Lumiere. Imported editions also appear in the shared catalog.'}
                </p>
                {books.map(book => (
                  <div
                    key={catalogBookKey(book)}
                    className="flex items-start gap-4 p-3 rounded-xl border border-stone-200 hover:border-stone-300 hover:shadow-sm transition-all group"
                  >
                    {/* Cover or placeholder */}
                    <div className="w-14 h-20 rounded-lg flex-shrink-0 overflow-hidden bg-stone-100 border border-stone-200">
                      <BookCoverImage url={book.coverUrl} title={book.title} alt="" className="w-full h-full object-cover" />
                    </div>

                    {/* Book details */}
                    <div className="flex-1 min-w-0">
                      <h4 className="text-sm font-medium text-stone-800 leading-snug line-clamp-2 mb-0.5">
                        {book.title}
                      </h4>
                      <p className="text-xs text-stone-600 mb-1">{book.author}</p>
                      {book.updated && (
                        <p className="text-[10px] text-stone-600 mb-1">{book.updated}</p>
                      )}
                      {book.categories.length > 0 && (
                        <div className="flex flex-wrap gap-1 mb-1">
                          {book.categories.slice(0, 3).map((cat, i) => (
                            <span key={i} className="text-[10px] px-1.5 py-0.5 bg-stone-100 text-stone-600 rounded font-medium">
                              {cat}
                            </span>
                          ))}
                        </div>
                      )}
                      {book.summary && (
                        <p className="text-xs text-stone-600 leading-relaxed line-clamp-2">{book.summary}</p>
                      )}
                    </div>

                    {book.catalogUrl && (
                      <button
                        onClick={() => handleBrowseCatalog({
                          name: book.title,
                          url: book.catalogUrl,
                          website: book.catalogUrl,
                          description: 'OPDS subcatalog',
                          count: 'OPDS subcatalog',
                          accent: selectedCatalog.accent,
                        })}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 bg-stone-100 hover:bg-stone-200 border border-stone-200 rounded-lg transition-all flex-shrink-0 whitespace-nowrap"
                      >
                        <BookOpen aria-hidden="true" className="w-3.5 h-3.5" />
                        Browse
                      </button>
                    )}

                    {/* Download button */}
                    {book.downloadUrl && (
                      <a
                        href={book.downloadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-all flex-shrink-0 whitespace-nowrap"
                      >
                        {book.downloadType.includes('html')
                          ? <ExternalLink aria-hidden="true" className="w-3.5 h-3.5" />
                          : <Download aria-hidden="true" className="w-3.5 h-3.5" />}
                        {book.downloadType.includes('epub') ? 'Download EPUB'
                          : book.downloadType.includes('pdf') ? 'Download PDF'
                          : book.downloadType.includes('text') ? 'Download TXT'
                          : book.downloadType.includes('html') ? 'Read'
                          : 'Open'}
                      </a>
                    )}
                    {getReadableFormat(book) && canImportBook(book.feedPageUrl ?? selectedCatalog.url, book) && (
                      <button
                        onClick={() => void handleAddBook(book)}
                        disabled={addingBookId !== null || (quotaExhausted && !book.sharedEdition)}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-green-700 hover:bg-green-600 disabled:opacity-60 disabled:cursor-not-allowed rounded-lg transition-all flex-shrink-0 whitespace-nowrap"
                      >
                        {addingBookId === book.id
                          ? <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" />
                          : <BookPlus aria-hidden="true" className="w-3.5 h-3.5" />}
                        {addingBookId === book.id ? 'Adding...' : book.sharedEdition ? 'Save to Library' : 'Add to Library'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div ref={pageBoundary} aria-hidden="true" className="h-px" />
          </div>
        ) : (
          /* Catalog List View */
          <>
            {/* Search */}
            <div className="px-6 pt-4 pb-2 flex-shrink-0">
              <div className="relative">
                <Search aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-600" />
                <input
                  type="text"
                  aria-label="Search online catalog" value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search catalogs..."
                  className="w-full pl-11 pr-4 py-3 bg-stone-50 border border-stone-200 rounded-xl text-stone-800 placeholder-stone-600 text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/30 focus:border-amber-600/40 transition-all"
                />
              </div>
            </div>

            {/* Info banner */}
            <div className="px-6 py-2 flex-shrink-0">
              <p className="text-xs text-stone-600 flex items-center gap-1.5">
                <BookOpen aria-hidden="true" className="w-3.5 h-3.5" />
                Browse OPDS catalogs or enter an RSS/Atom feed URL to read its latest entries.
              </p>
            </div>

            <form onSubmit={handleLoadRssFeed} className="px-6 py-3 flex items-center gap-2 flex-shrink-0">
              <input
                type="url"
                value={rssFeedUrl}
                onChange={(event) => setRssFeedUrl(event.target.value)}
                placeholder="https://example.com/feed.xml"
                aria-label="RSS feed URL"
                required
                className="min-w-0 flex-1 px-4 py-2.5 bg-stone-50 border border-stone-200 rounded-xl text-stone-800 placeholder-stone-600 text-sm focus:outline-none focus:ring-2 focus:ring-amber-600/30 focus:border-amber-600/40 transition-all"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-white bg-amber-700 hover:bg-amber-800 px-3 py-2.5 rounded-lg transition-all flex-shrink-0"
              >
                <BookMarked aria-hidden="true" className="w-3.5 h-3.5" />
                Read Feed
              </button>
            </form>

            {/* Catalog list */}
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-2 space-y-3 [scrollbar-gutter:stable]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p role="status" className="text-sm text-stone-600">
                  {checkingSources ? 'Checking catalog availability…' : sourceError}
                </p>
                <button
                  type="button"
                  onClick={() => void checkSources()}
                  disabled={checkingSources}
                  className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700 disabled:opacity-60"
                >
                  Check sources
                </button>
              </div>
              {filtered.map((catalog) => {
                const unavailable = statuses[catalog.url];
                return (
                  <div
                    key={catalog.name}
                    className="flex items-start gap-4 p-4 rounded-xl border border-stone-200 hover:border-stone-300 hover:shadow-md transition-all group"
                  >
                    <div className={`w-12 h-12 rounded-xl bg-gradient-to-br ${catalog.accent} flex items-center justify-center flex-shrink-0 shadow-sm`}>
                      <BookOpen aria-hidden="true" className="w-5 h-5 text-white" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <h3 className="font-serif font-semibold text-stone-800 text-base">{catalog.name}</h3>
                        <span className="text-xs px-2 py-0.5 bg-stone-100 text-stone-600 rounded-full font-medium whitespace-nowrap">
                          {catalog.count}
                        </span>
                      </div>
                      <p className="text-sm text-stone-600 leading-relaxed mb-3">{catalog.description}</p>
                      {unavailable && <p className="mb-2 text-sm text-stone-600">{unavailable}</p>}
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          onClick={() => handleShowCatalog(catalog)}
                          disabled={Boolean(unavailable) && !catalog.collections}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-white bg-amber-700 hover:bg-amber-800 px-3 py-1.5 rounded-lg transition-all disabled:opacity-50"
                        >
                          <BookMarked aria-hidden="true" className="w-3.5 h-3.5" />
                          Browse Books
                        </button>
                        <span className="text-stone-300">|</span>
                        <a
                          href={catalog.website}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600 hover:text-stone-800 transition-colors"
                        >
                          <ExternalLink aria-hidden="true" className="w-3.5 h-3.5" />
                          Visit website
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })}

              {filtered.length === 0 && (
                <div className="text-center py-12">
                  <p className="text-stone-600 text-sm">No catalogs found matching "{query}"</p>
                </div>
              )}
            </div>
          </>
        )}
        {selectedCatalog && (pageLoading || pageError) && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 p-4">
            {pageError ? (
              <div className="pointer-events-auto rounded-xl border border-stone-200 bg-white p-4 text-sm shadow-lg">
                <p role="alert">{pageError}</p>
                <button type="button" className="mt-2 font-semibold text-amber-700 underline" onClick={() => {
                  scrollRegion.current?.focus({ preventScroll: true });
                  void loadNextPage();
                }}>
                  Retry loading more entries
                </button>
              </div>
            ) : (
              <div role="status" className="catalog-page-loading space-y-2">
                <span className="sr-only">{checkingSecurity ? 'Complete the security check to load more entries.' : 'Loading more entries…'}</span>
                {[0, 1].map(row => (
                  <div aria-hidden="true" key={row} className="relative flex gap-4 overflow-hidden rounded-xl border border-stone-200 bg-white p-3 shadow-sm">
                    <div className="h-20 w-14 shrink-0 rounded-lg bg-stone-100" />
                    <div className="flex-1 space-y-2 py-2">
                      <div className="h-3 w-2/3 rounded bg-stone-100" />
                      <div className="h-2 w-1/3 rounded bg-stone-100" />
                    </div>
                    <div className="catalog-page-shimmer absolute inset-0" />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
