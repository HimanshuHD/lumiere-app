import { attempt, requireValue } from '@/domain/errors';
import { useState, useCallback, useRef, useEffect, type FormEvent } from 'react';
import { useIntegrations } from '@/shared/integrations';
import { publicConfig } from '@/shared/config';
import { appendCatalogBooks, catalogBookKey, type CatalogSourceStatuses, type OpdsBook } from '@/domain/catalog';
import type { Document } from '@/domain/documents';
import { useAuth } from '@/features/auth';
import { useToast } from '@/shared/ui';
import { requestTurnstileToken } from '@/lib/turnstile';
import { supabaseCatalogCollectionStore } from '@/app/document-operations';
import { importCatalogDocumentToCollection } from '@/services/catalogImport';
import { supabaseCatalogImportStore } from '@/app/document-operations';

export interface OpdsCatalog {
  name: string;
  url: string;
  website: string;
  description: string;
  count: string;
  accent: string;
  collections?: { title: string; description: string; url: string; external?: boolean }[];
}

export function getReadableFormat(book: OpdsBook): 'epub' | 'pdf' | null {
  const type = book.downloadType.toLowerCase();
  if (type.includes('epub') || /\.epub(?:3)?(?:$|[.?])/i.test(book.downloadUrl)) return 'epub';
  if (type.includes('pdf') || /\.pdf(?:$|[.?])/i.test(book.downloadUrl)) return 'pdf';
  return null;
}

export function canImportBook(catalogUrl: string | undefined, book: OpdsBook): boolean {
  if (!catalogUrl || !book.id) return false;
  if (book.importable !== undefined) return book.importable;
  if (!/^public domain in the usa\.?$/i.test(book.rights.trim())) return false;
  try {
    const url = new URL(catalogUrl);
    return url.protocol === 'https:' &&
      ['gutenberg.org', 'www.gutenberg.org', 'm.gutenberg.org', 'aleph.gutenberg.org'].includes(url.hostname);
  } catch {
    return false;
  }
}


export function useCatalogController(open: boolean, onClose: () => void, onBookAdded: (document: Document) => void, onImportSettled?: () => void) {
  const { catalogFeed: fetchCatalogFeed, catalogSources: fetchCatalogSources } = useIntegrations();
  const pendingImport = useRef<symbol | null>(null);
  const retryOperation = useRef<{ key: string; id: string } | null>(null);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const { user } = useAuth();
  const { showToast } = useToast();
  const [query, setQuery] = useState('');
  const [rssFeedUrl, setRssFeedUrl] = useState('');
  const [selectedCatalog, setSelectedCatalog] = useState<OpdsCatalog | null>(null);
  const [catalogHistory, setCatalogHistory] = useState<OpdsCatalog[]>([]);
  const [books, setBooks] = useState<OpdsBook[]>([]);
  const [nextUrl, setNextUrl] = useState('');
  const [pageLoading, setPageLoading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<CatalogSourceStatuses>({});
  const [checkingSources, setCheckingSources] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [feedTitle, setFeedTitle] = useState('');
  const [loading, setLoading] = useState(false);
  const [checkingSecurity, setCheckingSecurity] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addingBookId, setAddingBookId] = useState<string | null>(null);
  const turnstileContainerRef = useRef<HTMLDivElement>(null);

  const sourceRequest = useRef<AbortController | null>(null);
  const challenge = useCallback(async (signal: AbortSignal) => {
    signal.throwIfAborted();
    const container = turnstileContainerRef.current;
    if (!container) throw new Error('The security check is unavailable. Please try again.');
    return requestTurnstileToken(container, publicConfig.turnstileSiteKey, signal);
  }, []);

  const checkSources = useCallback(async () => {
    sourceRequest.current?.abort();
    const controller = new AbortController();
    sourceRequest.current = controller;
    setCheckingSources(true);
    setSourceError(null);
    try {
      const statuses = await fetchCatalogSources(() => challenge(controller.signal), controller.signal);
      if (!controller.signal.aborted) setStatuses(statuses);
    } catch (error) {
      if (!controller.signal.aborted) {
        setSourceError(error instanceof Error ? error.message : 'Catalog availability could not be checked.');
      }
    } finally {
      if (!controller.signal.aborted) setCheckingSources(false);
    }
  }, [challenge, fetchCatalogSources]);

  const signedInUserId = user?.id;
  useEffect(() => {
    setStatuses({});
    setSourceError(null);
    setCheckingSources(false);
    if (open && signedInUserId) void checkSources();
    return () => sourceRequest.current?.abort();
  }, [checkSources, open, signedInUserId]);

  const request = useRef<AbortController | null>(null);
  const pageRequest = useRef<AbortController | null>(null);
  const visitedPages = useRef(new Set<string>());
  const resetPagination = useCallback(() => {
    pageRequest.current?.abort();
    pageRequest.current = null;
    visitedPages.current.clear();
    setNextUrl('');
    setPageLoading(false);
    setPageError(null);
  }, []);
  const fetchFeedPage = useCallback((url: string, signal: AbortSignal) =>
    fetchCatalogFeed(url, async () => {
      signal.throwIfAborted();
      setCheckingSecurity(true);
      try { return await challenge(signal); }
      finally { if (!signal.aborted) setCheckingSecurity(false); }
    }, signal), [challenge, fetchCatalogFeed]);
  const invalidateImport = useCallback(() => {
    pendingImport.current = null;
    retryOperation.current = null;
    setAddingBookId(null);
  }, []);
  useEffect(() => {
    if (!open) { request.current?.abort(); resetPagination(); invalidateImport(); }
    return () => { request.current?.abort(); pageRequest.current?.abort(); pendingImport.current = null; };
  }, [open, resetPagination, invalidateImport]);
  const loadCatalog = useCallback(async (catalog: OpdsCatalog) => {
    invalidateImport();
    sourceRequest.current?.abort();
    setCheckingSources(false);
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setSelectedCatalog(catalog);
    setBooks([]);
    resetPagination();
    setFeedTitle(catalog.name);
    setError(null);
    setCheckingSecurity(false);
    setLoading(!catalog.collections);
    if (catalog.collections) return;
    try {
      const data = await fetchFeedPage(catalog.url, controller.signal);
      if (controller.signal.aborted) return;
      visitedPages.current.add(catalog.url);
      setFeedTitle(data.title || catalog.name);
      setBooks(appendCatalogBooks([], data.books, catalog.url));
      setNextUrl(visitedPages.current.has(data.nextUrl) ? '' : data.nextUrl);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load catalog books');
    } finally {
      if (!controller.signal.aborted) { setCheckingSecurity(false); setLoading(false); }
    }
  }, [fetchFeedPage, invalidateImport, resetPagination]);

  const loadNextPage = useCallback(async () => {
    if (!open || !nextUrl || pageRequest.current || visitedPages.current.has(nextUrl)) return;
    const controller = new AbortController();
    pageRequest.current = controller;
    setPageError(null);
    setPageLoading(true);
    try {
      const data = await fetchFeedPage(nextUrl, controller.signal);
      if (controller.signal.aborted) return;
      visitedPages.current.add(nextUrl);
      setBooks(previous => appendCatalogBooks(previous, data.books, nextUrl));
      setNextUrl(visitedPages.current.has(data.nextUrl) ? '' : data.nextUrl);
    } catch (err) {
      if (!controller.signal.aborted) setPageError(err instanceof Error ? err.message : 'Could not load more entries.');
    } finally {
      if (pageRequest.current === controller) {
        pageRequest.current = null;
        setPageLoading(false);
      }
    }
  }, [open, nextUrl, fetchFeedPage]);

  const handleShowCatalog = useCallback((catalog: OpdsCatalog) => {
    setCatalogHistory([]);
    void loadCatalog(catalog);
  }, [loadCatalog]);

  const handleBrowseCatalog = useCallback((catalog: OpdsCatalog) => {
    if (selectedCatalog) {
      setCatalogHistory((history) => [...history, selectedCatalog]);
    }
    void loadCatalog(catalog);
  }, [loadCatalog, selectedCatalog]);

  const handleAddBook = useCallback(async (book: OpdsBook) => {
    if (pendingImport.current) return;
    if (!user) {
      showToast('Sign in to add books to your library.', 'error');
      return;
    }
    const catalogUrl = book.feedPageUrl ?? selectedCatalog?.url;
    if (!catalogUrl || !canImportBook(catalogUrl, book)) {
      showToast('This edition is unavailable for import.', 'error');
      return;
    }
    const format = getReadableFormat(book);
    if (!format) {
      showToast('This catalog entry does not provide a readable EPUB or PDF edition.', 'error');
      return;
    }

    const token = Symbol('catalog import');
    pendingImport.current = token;
    const bookId = book.id;
    const key = JSON.stringify([user.id, catalogUrl, bookId, book.downloadUrl, format]);
    const operation = retryOperation.current?.key === key
      ? retryOperation.current
      : { key, id: crypto.randomUUID() };
    retryOperation.current = operation;
    setAddingBookId(bookId);
    try {
      const collectionDocument = requireValue(await attempt(() => importCatalogDocumentToCollection(
        supabaseCatalogImportStore,
        supabaseCatalogCollectionStore,
        user.id,
        {
          catalogUrl,
          bookId,
          downloadUrl: book.downloadUrl,
          format,
          operationId: operation.id,
        },
      )));
      if (!active.current || pendingImport.current !== token) return;
      retryOperation.current = null;
      const savedKey = catalogBookKey(book);
      setBooks(current => current.map(entry => catalogBookKey(entry) === savedKey
        ? { ...entry, sharedEdition: true }
        : entry));
      const remaining = collectionDocument.remainingDailyImports;
      const allowance = remaining === undefined ? '' : ` New catalog imports left in your 24-hour allowance: ${remaining}.`;
      showToast(`Book added to My Library. Opening it now.${allowance}`);
      onBookAdded(collectionDocument);
    } catch (err) {
      if (active.current && pendingImport.current === token) showToast(err instanceof Error ? err.message : 'Could not add this book to your library.', 'error');
    } finally {
      if (pendingImport.current === token) {
        pendingImport.current = null;
        if (active.current) setAddingBookId(null);
      }
      if (active.current) onImportSettled?.();
    }
  }, [onBookAdded, onImportSettled, selectedCatalog, showToast, user]);

  const handleLoadRssFeed = useCallback((event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const url = rssFeedUrl.trim();
    if (!url) return;
    void handleShowCatalog({
      name: 'RSS Feed',
      url,
      website: url,
      description: 'RSS feed',
      count: 'RSS Feed',
      accent: 'from-blue-500 to-blue-600',
    });
  }, [handleShowCatalog, rssFeedUrl]);

  const handleBack = useCallback(() => {
    invalidateImport();
    const previousCatalog = catalogHistory[catalogHistory.length - 1];
    if (previousCatalog) {
      setCatalogHistory((history) => history.slice(0, -1));
      void loadCatalog(previousCatalog);
      return;
    }
    request.current?.abort();
    setLoading(false);
    setSelectedCatalog(null);
    setBooks([]);
    resetPagination();
    setCheckingSecurity(false);
    setFeedTitle('');
    setError(null);
  }, [catalogHistory, loadCatalog, invalidateImport, resetPagination]);

  const handleClose = useCallback(() => {
    invalidateImport();
    request.current?.abort();
    sourceRequest.current?.abort();
    onClose();
    setLoading(false);
    setSelectedCatalog(null);
    setCatalogHistory([]);
    setBooks([]);
    resetPagination();
    setCheckingSecurity(false);
    setFeedTitle('');
    setError(null);
    setQuery('');
    setRssFeedUrl('');
  }, [onClose, invalidateImport, resetPagination]);

  return { nextUrl, pageLoading, pageError, loadNextPage, statuses, checkingSources, sourceError, checkSources, loadCatalog, query, setQuery, rssFeedUrl, setRssFeedUrl, selectedCatalog, catalogHistory, books, feedTitle, loading, checkingSecurity, error, addingBookId, turnstileContainerRef, handleShowCatalog, handleBrowseCatalog, handleAddBook, handleLoadRssFeed, handleBack, handleClose };
}
