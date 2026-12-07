import { useState, useRef, useEffect, useCallback } from 'react';
import type { Location as EpubLocation } from 'epubjs';
import type EpubContents from 'epubjs/types/contents';
import type EpubBook from 'epubjs/types/book';
import type { NavItem } from 'epubjs/types/navigation';
import type EpubRendition from 'epubjs/types/rendition';
import type { ReaderSettings } from '@/domain/reader-preferences';
import type { ReaderPosition } from '@/domain/reading-position';
import { applyEpubTypography, measureEpubPages } from './pagination';
export type EpubReadingMode = 'single' | 'spread' | 'continuous';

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
  onPosition: (position: Extract<ReaderPosition, { format: 'epub' }>) => void, settings: ReaderSettings) {
  const [epubMode, setEpubMode] = useState<EpubReadingMode>('single');
  const [epubFixedLayout, setEpubFixedLayout] = useState(false);
  const epubSource = useRef<{ url: string; data: ArrayBuffer } | null>(null);
  const [epubReady, setEpubReady] = useState(false);
  const [epubLoading, setEpubLoading] = useState(false);
  const [epubError, setEpubError] = useState<string | null>(null);
  const [epubLoadAttempt, setEpubLoadAttempt] = useState(0);
  const [epubPosition, setEpubPosition] = useState({ section: 0, page: 1, progress: 0 });
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [bookPagination, setBookPagination] = useState<Awaited<ReturnType<typeof measureEpubPages>> | null>(null);
  const [epubContents, setEpubContents] = useState<NavItem[]>([]);
  const [epubSection, setEpubSection] = useState('');
  const [epubAtStart, setEpubAtStart] = useState(true);
  const [epubAtEnd, setEpubAtEnd] = useState(false);
  const epubViewerRef = useRef<HTMLDivElement>(null);
  const epubRenditionRef = useRef<EpubRendition | null>(null);
  const epubFixedLayoutRef = useRef(false);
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
    setEpubPosition({ section: 0, page: 1, progress: 0 });
    container.replaceChildren();

    const markScrollInteraction = () => {
      if (restorationComplete) epubInteractionRef.current = true;
    };
    const markScrollKey = (event: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) {
        markScrollInteraction();
      }
    };

    const loadEpub = async () => {
      try {
        const cached = epubSource.current;
        const data = cached?.url === fileUrl ? cached.data : await fetchEpubFile(fileUrl);

        const ePub = (await import('epubjs')).default;
        if (cancelled) return;
        epubSource.current = { url: fileUrl, data };
        book = ePub(data);
        await book.ready;
        if (cancelled) return;
        const spine = await book.loaded.spine;
        const navigation = await book.loaded.navigation;
        if (cancelled) return;

        const displayOptions = (book as EpubBook & { displayOptions?: { fixedLayout?: string } }).displayOptions;
        const fixedLayout = book.packaging.metadata.layout === 'pre-paginated' || displayOptions?.fixedLayout === 'true';
        epubFixedLayoutRef.current = fixedLayout;
        setEpubFixedLayout(fixedLayout);
        const scrolling = !fixedLayout && epubMode === 'continuous';
        setEpubContents(navigation.toc);
        let width = container.clientWidth;
        let height = container.clientHeight;
        rendition = book.renderTo(container, {
          width: '100%',
          height: '100%',
          manager: scrolling ? 'continuous' : 'default',
          flow: scrolling ? 'scrolled-doc' : 'paginated',
          spread: !fixedLayout && epubMode === 'spread' ? 'auto' : 'none',
          minSpreadWidth: 600,
        });
        epubRenditionRef.current = rendition;
        rendition.on('resized', () => { epubInteractionRef.current = false; });
        rendition.on('click', markScrollInteraction);
        if (scrolling) {
          rendition.hooks.content.register((contents: EpubContents) => {
            const document = contents.document;
            document.addEventListener('wheel', markScrollInteraction, { passive: true });
            document.addEventListener('touchmove', markScrollInteraction, { passive: true });
            document.addEventListener('keydown', markScrollKey);
          });
        }
        rendition.on('relocated', (location: EpubLocation) => {
          if (cancelled || !location.start) return;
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
            section: location.start.index,
            page: location.start.displayed.page,
            progress: position.approximateProgress,
          });
          if (!epubLocationRef.current || (restorationComplete && epubInteractionRef.current)) epubLocationRef.current = position;
          if (restorationComplete && epubInteractionRef.current) onPosition(position);
        });
        await rendition.started;
        if (cancelled) return;
        // Metadata can override the constructor spread setting during startup.
        rendition.spread(!fixedLayout && epubMode === 'spread' ? 'auto' : 'none', 600);
        const savedCfi = epubLocationRef.current?.cfi;
        try {
          await rendition.display(savedCfi || undefined);
        } catch (error) {
          if (cancelled) return;
          if (!savedCfi) throw error;
          setEpubPositionWarning('The saved location is unavailable. Opened the beginning of this book.');
          epubLocationRef.current = null;
          await rendition.display();
        }
        restorationComplete = true;
        if (cancelled) return;
        setViewport({ width, height });
        setEpubReady(true);
        setEpubLoading(false);
        resizeObserver = new ResizeObserver(() => {
          const nextWidth = container.clientWidth;
          const nextHeight = container.clientHeight;
          if (!nextWidth || !nextHeight || (nextWidth === width && nextHeight === height)) return;
          width = nextWidth;
          height = nextHeight;
          setViewport({ width, height });
          epubInteractionRef.current = false;
          // epub.js accepts a CFI in its resize event, but its published type omits it.
          const resize = rendition?.resize as ((width: number, height: number, cfi?: string) => void) | undefined;
          resize?.call(rendition, width, height, epubLocationRef.current?.cfi);
        });
        resizeObserver.observe(container);
      } catch (err) {
        if (cancelled) return;
        setEpubError(err instanceof Error ? err.message : 'Could not open this EPUB file.');
        setEpubLoading(false);
      }
    };

    if (epubMode === 'continuous') {
      container.addEventListener('wheel', markScrollInteraction, { passive: true });
      container.addEventListener('touchmove', markScrollInteraction, { passive: true });
      container.addEventListener('pointerdown', markScrollInteraction);
      container.addEventListener('keydown', markScrollKey);
    }
    void loadEpub();

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      container.removeEventListener('wheel', markScrollInteraction);
      container.removeEventListener('touchmove', markScrollInteraction);
      container.removeEventListener('pointerdown', markScrollInteraction);
      container.removeEventListener('keydown', markScrollKey);
      if (epubRenditionRef.current === rendition) epubRenditionRef.current = null;
      rendition?.destroy();
      book?.destroy();
    };
  }, [fileUrl, enabled, epubLoadAttempt, onPosition, initialPosition, epubMode]);

  const { fontSize, lineSpacing, typeface, readingWidth } = settings;
  useEffect(() => {
    setBookPagination(null);
    const source = epubSource.current;
    if (!epubReady || source?.url !== fileUrl || !viewport.width || !viewport.height || epubMode === 'continuous') return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void measureEpubPages(source.data, {
        ...viewport, flow: 'paginated',
        spread: !epubFixedLayout && epubMode === 'spread' ? 'auto' : 'none',
        minSpreadWidth: 600,
      }, { fontSize, lineSpacing, typeface }, epubFixedLayout, controller.signal)
        .then(result => { if (!controller.signal.aborted) setBookPagination(result); })
        .catch(() => { /* The reader remains usable if a section cannot be measured. */ });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [epubReady, fileUrl, viewport, epubMode, epubFixedLayout, fontSize, lineSpacing, typeface]);
  useEffect(() => {
    const rendition = epubRenditionRef.current;
    if (!epubReady || !rendition || epubFixedLayoutRef.current) return;

    const cfi = epubLocationRef.current?.cfi;
    epubInteractionRef.current = false;
    applyEpubTypography(rendition, { fontSize, lineSpacing, typeface });
    if (epubMode === 'continuous') {
      const measure = { narrow: '42rem', wide: '88rem', full: '100%' }[readingWidth];
      rendition.themes.override('padding-inline', `max(3.25rem, (100% - ${measure}) / 2)`, true);
    }
    if (cfi) void rendition.display(cfi).catch(() => {
      if (epubRenditionRef.current === rendition) setEpubPositionWarning('Could not restore the exact location after changing the reading settings.');
    });
  }, [epubReady, fontSize, lineSpacing, typeface, epubMode, readingWidth]);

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

  const section = bookPagination?.pages.get(epubPosition.section);
  const wholeBookPosition = {
    page: section ? section.offset + Math.min(section.count, Math.max(1, epubPosition.page)) : null,
    total: bookPagination?.total ?? null,
    progress: epubPosition.progress,
  };
  return { epubMode, setEpubMode, epubFixedLayout, epubReady, epubLoading, epubError, setEpubLoadAttempt, epubPosition: wholeBookPosition, epubAtStart, epubAtEnd,
    epubViewerRef, epubPositionWarning, turnEpubPage, epubContents, epubSection, goToEpubSection };
}
