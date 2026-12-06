import { useState, useRef, useEffect, useCallback } from 'react';
import type { Location as EpubLocation } from 'epubjs';
import type EpubBook from 'epubjs/types/book';
import type { NavItem } from 'epubjs/types/navigation';
import type EpubRendition from 'epubjs/types/rendition';
import type { ReaderPosition } from '@/domain/reading-position';
const epubFileRequests = new Map<string, Promise<ArrayBuffer>>();

function fetchEpubFile(url: string): Promise<ArrayBuffer> {
  const existingRequest = epubFileRequests.get(url);
  if (existingRequest) return existingRequest;

  const request = fetch(url).then(async (response) => {
    if (!response.ok) {
      throw new Error(`Could not load the saved book file (${response.status}).`);
    }
    const data = await response.arrayBuffer();
    const bytes = new Uint8Array(data);
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
      throw new Error('The saved file is not a valid EPUB archive. Try removing it and adding it again from the catalog.');
    }
    return data;
  });
  epubFileRequests.set(url, request);
  void request.finally(() => {
    if (epubFileRequests.get(url) === request) epubFileRequests.delete(url);
  }).catch(() => {});
  return request;
}

export function useEpubController(fileUrl: string | null, enabled: boolean, initialPosition: ReaderPosition | null,
  onPosition: (position: Extract<ReaderPosition, { format: 'epub' }>) => void) {
  const [epubReady, setEpubReady] = useState(false);
  const [epubLoading, setEpubLoading] = useState(false);
  const [epubError, setEpubError] = useState<string | null>(null);
  const [epubLoadAttempt, setEpubLoadAttempt] = useState(0);
  const [epubPosition, setEpubPosition] = useState({ page: 1, total: 1, progress: 0 });
  const [epubContents, setEpubContents] = useState<NavItem[]>([]);
  const [epubSection, setEpubSection] = useState('');
  const [epubAtStart, setEpubAtStart] = useState(true);
  const [epubAtEnd, setEpubAtEnd] = useState(false);
  const epubViewerRef = useRef<HTMLDivElement>(null);
  const epubRenditionRef = useRef<EpubRendition | null>(null);
  const epubInteractionRef = useRef(false);
  const epubLocationRef = useRef<Extract<ReaderPosition, { format: 'epub' }> | null>(null);
  const [epubPositionWarning, setEpubPositionWarning] = useState<string | null>(null);
  // EPUB rendering
  useEffect(() => {
    if (!enabled || !fileUrl || !epubViewerRef.current) return;

    if (!epubLocationRef.current && initialPosition?.format === 'epub') epubLocationRef.current = initialPosition;
    const container = epubViewerRef.current;
    let cancelled = false;
    let rendition: EpubRendition | undefined;
    let book: EpubBook | undefined;
    let restorationComplete = false;
    let resizeObserver: ResizeObserver | undefined;
    epubInteractionRef.current = false;

    setEpubReady(false);
    setEpubLoading(true);
    setEpubError(null);
    setEpubPositionWarning(null);
    setEpubContents([]);
    setEpubSection('');
    setEpubAtStart(true);
    setEpubAtEnd(false);
    setEpubPosition({ page: 1, total: 1, progress: 0 });
    container.replaceChildren();

    const loadEpub = async () => {
      try {
        const data = await fetchEpubFile(fileUrl);

        const ePub = (await import('epubjs')).default;
        if (cancelled) return;
        book = ePub(data);
        await book.ready;
        if (cancelled) return;
        const spine = await book.loaded.spine;
        const navigation = await book.loaded.navigation;
        if (cancelled) return;

        setEpubContents(navigation.toc);
        let width = container.clientWidth;
        let height = container.clientHeight;
        rendition = book.renderTo(container, {
          width: '100%',
          height: '100%',
        });
        epubRenditionRef.current = rendition;
        rendition.on('resized', () => { epubInteractionRef.current = false; });
        rendition.on('click', () => { epubInteractionRef.current = true; });
        rendition.on('relocated', (location: EpubLocation) => {
          if (cancelled) return;
          setEpubSection(location.start.href);
          setEpubAtStart(location.atStart);
          setEpubAtEnd(location.atEnd);
          const pages = Math.max(1, location.start.displayed.total);
          const sectionProgress = Math.max(0, (location.start.displayed.page - 1) / pages);
          const position: Extract<ReaderPosition, { format: 'epub' }> = {
            version: 1, format: 'epub', cfi: location.start.cfi,
            approximateProgress: location.atEnd ? 1 : Math.min(1, Math.max(0, (location.start.index + sectionProgress) / Math.max(1, spine.length))),
          };
          setEpubPosition({
            page: location.start.displayed.page,
            total: location.start.displayed.total,
            progress: position.approximateProgress,
          });
          epubLocationRef.current = position;
          if (restorationComplete && epubInteractionRef.current) onPosition(position);
        });
        const savedCfi = epubLocationRef.current?.cfi;
        try {
          await rendition.display(savedCfi || undefined);
        } catch (error) {
          if (cancelled) return;
          if (!savedCfi) throw error;
          setEpubPositionWarning('The saved location is unavailable. Opened the beginning of this book.');
          await rendition.display();
        }
        restorationComplete = true;
        if (cancelled) return;
        setEpubReady(true);
        setEpubLoading(false);
        resizeObserver = new ResizeObserver(() => {
          const nextWidth = container.clientWidth;
          const nextHeight = container.clientHeight;
          if (!nextWidth || !nextHeight || (nextWidth === width && nextHeight === height)) return;
          width = nextWidth;
          height = nextHeight;
          rendition?.resize(width, height);
        });
        resizeObserver.observe(container);
      } catch (err) {
        if (cancelled) return;
        setEpubError(err instanceof Error ? err.message : 'Could not open this EPUB file.');
        setEpubLoading(false);
      }
    };

    void loadEpub();

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      if (epubRenditionRef.current === rendition) epubRenditionRef.current = null;
      rendition?.destroy();
      book?.destroy();
    };
  }, [fileUrl, enabled, epubLoadAttempt, onPosition, initialPosition]);

  const turnEpubPage = useCallback(async (direction: 'previous' | 'next') => {
    const rendition = epubRenditionRef.current;
    if (!rendition) return;
    try {
      epubInteractionRef.current = true;
      if (direction === 'previous') await rendition.prev();
      else await rendition.next();
    } catch (err) {
      setEpubError(err instanceof Error ? err.message : 'Could not turn the EPUB page.');
    }
  }, []);

  const goToEpubSection = useCallback(async (href: string) => {
    const rendition = epubRenditionRef.current;
    if (!rendition) return;
    try {
      epubInteractionRef.current = true;
      await rendition.display(href);
    } catch {
      setEpubPositionWarning('This contents entry is unavailable.');
    }
  }, []);

  return { epubReady, epubLoading, epubError, setEpubLoadAttempt, epubPosition, epubAtStart, epubAtEnd,
    epubViewerRef, epubPositionWarning, turnEpubPage, epubContents, epubSection, goToEpubSection };
}
