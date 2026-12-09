import { useState, useRef, useEffect, useCallback } from 'react';
import type { Location as EpubLocation } from 'epubjs';
import type EpubContents from 'epubjs/types/contents';
import type EpubBook from 'epubjs/types/book';
import type { NavItem } from 'epubjs/types/navigation';
import type Section from 'epubjs/types/section';
import type EpubRendition from 'epubjs/types/rendition';
import type { ReaderSettings } from '@/domain/reader-preferences';
import { fraction, type ReaderPosition } from '@/domain/reading-position';
import type { BookmarkLocation } from '@/domain/location-bookmarks';
import { applyEpubAppearance } from './appearance';
export type EpubReadingMode = 'single' | 'spread';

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
  const [epubPosition, setEpubPosition] = useState({ chapter: 0, total: 0, progress: 0 });
  const [epubReflowing, setEpubReflowing] = useState(false);
  const appearanceRef = useRef(settings);
  const appliedAppearance = useRef<ReaderSettings | null>(null);
  useEffect(() => { appearanceRef.current = settings; }, [settings]);
  const [epubContents, setEpubContents] = useState<NavItem[]>([]);
  const [epubSection, setEpubSection] = useState('');
  const [epubAtStart, setEpubAtStart] = useState(true);
  const [epubAtEnd, setEpubAtEnd] = useState(false);
  const epubViewerRef = useRef<HTMLDivElement>(null);
  const [epubBookmarkLocation, setEpubBookmarkLocation] = useState<Extract<BookmarkLocation, { format: 'epub' }> | null>(null);
  const epubSpineSize = useRef(0);
  const epubBookRef = useRef<EpubBook | null>(null);
  const bookmarkJump = useRef(false);
  const epubRenditionRef = useRef<EpubRendition | null>(null);
  const adjacentChapter = useRef<{ previous?: number; next?: number }>({});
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
    let scrollsVertically = false;
    let fixedLayout = false;
    const surface = container.parentElement;
    let scrollbarObserver: ResizeObserver | undefined;
    const workspace = container.closest('.reader-workspace');
    let resizeObserver: ResizeObserver | undefined;
    let initialLayoutFrame = 0;
    let hasRelocated = false;
    epubInteractionRef.current = false;

    setEpubReady(false);
    setEpubLoading(true);
    setEpubError(null);
    setEpubPositionWarning(null);
    setEpubContents([]);
    setEpubSection('');
    setEpubBookmarkLocation(null);
    setEpubAtStart(true);
    setEpubAtEnd(false);
    setEpubPosition({ chapter: 0, total: 0, progress: 0 });
    setEpubReflowing(false);
    adjacentChapter.current = {};
    container.replaceChildren();

    const markScrollInteraction = () => {
      if (restorationComplete) epubInteractionRef.current = true;
    };
    const handleReadingKey = (event: KeyboardEvent) => {
      if (!restorationComplete || !rendition || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if ((event.target as Element | null)?.closest?.('input, select, textarea, [contenteditable]')) return;
      if (document.querySelector('dialog[open]') || workspace?.querySelector('#reader-settings, .reader-stage[data-sidebar]')) return;
      const metadata = book?.packaging.metadata;
      const rtl = metadata && 'direction' in metadata && metadata.direction === 'rtl';
      const previous = ['ArrowUp', 'PageUp', rtl ? 'ArrowRight' : 'ArrowLeft'].includes(event.key);
      const next = ['ArrowDown', 'PageDown', rtl ? 'ArrowLeft' : 'ArrowRight'].includes(event.key);
      if (!previous && !next) return;
      event.preventDefault();
      epubInteractionRef.current = true;
      const viewport = scrollsVertically ? container.querySelector<HTMLElement>('.epub-container') : null;
      if (viewport) {
        const step = event.key === 'ArrowUp' || event.key === 'ArrowDown' ? 48 : Math.max(48, viewport.clientHeight - 40);
        const remaining = previous ? viewport.scrollTop : viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
        if (remaining > 1) {
          viewport.scrollBy({ top: previous ? -step : step, behavior: 'instant' });
          return;
        }
      }
      void (previous ? rendition.prev() : rendition.next()).catch(() => {
        if (!cancelled) setEpubPositionWarning('Could not move to the requested reading position.');
      });
    };

    const handleOuterReadingKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof Element && target !== document.body && target !== document.documentElement && !container.contains(target) &&
        !workspace?.contains(target) && !target.closest('.reader-header')) return;
      handleReadingKey(event);
    };

    const handleFrameWheel = (event: WheelEvent) => {
      if (!restorationComplete || event.ctrlKey || event.defaultPrevented || !event.deltaY) return;
      const viewport = container.querySelector<HTMLElement>('.epub-container');
      if (!viewport) return;
      event.preventDefault();
      markScrollInteraction();
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
      const distance = event.deltaY * scale;
      if (scrollsVertically) {
        viewport.scrollBy({ top: distance, behavior: 'instant' });
      } else {
        const direction = getComputedStyle(viewport).direction === 'rtl' ? -1 : 1;
        viewport.scrollBy({ left: distance * direction, behavior: 'instant' });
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
        epubBookRef.current = book;
        await book.ready;
        if (cancelled) return;
        const spine = await book.loaded.spine;
        if (cancelled) return;
        epubSpineSize.current = spine.length;
        const navigation = await book.loaded.navigation;
        const chapters: number[] = [];
        book.spine.each((section: Section) => { if (section.linear) chapters.push(section.index); });
        if (cancelled) return;

        const displayOptions = (book as EpubBook & { displayOptions?: { fixedLayout?: string } }).displayOptions;
        fixedLayout = book.packaging.metadata.layout === 'pre-paginated' || displayOptions?.fixedLayout === 'true';
        epubFixedLayoutRef.current = fixedLayout;
        setEpubFixedLayout(fixedLayout);
        scrollsVertically = !fixedLayout && epubMode !== 'spread';
        setEpubContents(navigation.toc);
        let width = container.clientWidth;
        let height = container.clientHeight;
        rendition = book.renderTo(container, {
          width,
          height,
          resizeOnOrientationChange: false,
          overflow: fixedLayout ? undefined : 'scroll',
          flow: scrollsVertically ? 'scrolled-doc' : 'paginated',
          spread: !fixedLayout && epubMode === 'spread' ? 'auto' : 'none',
          minSpreadWidth: 600,
        });
        epubRenditionRef.current = rendition;
        rendition.on('resized', () => {
          epubInteractionRef.current = false;
          if (restorationComplete) setEpubReflowing(true);
        });
        rendition.on('click', markScrollInteraction);
        rendition.hooks.content.register((contents: EpubContents) => {
          contents.document.addEventListener('keydown', handleReadingKey, true);
          if (!fixedLayout) {
            const style = contents.document.createElement('style');
            style.textContent = 'body, body :is(p, li, dd, dt, blockquote) { line-height: var(--lumiere-epub-leading) !important; }';
            contents.document.head.append(style);
            contents.document.addEventListener('wheel', handleFrameWheel, { passive: false });
            contents.document.addEventListener('touchmove', markScrollInteraction, { passive: true });
          }
        });
        const resizeViewport = () => {
          if (cancelled || !hasRelocated) return;
          const nextWidth = container.clientWidth;
          const nextHeight = container.clientHeight;
          if (!nextWidth || !nextHeight || (nextWidth === width && nextHeight === height)) return;
          width = nextWidth;
          height = nextHeight;
          epubInteractionRef.current = false;
          if (container.contains(document.activeElement) && document.activeElement !== container) container.focus({ preventScroll: true });
          // epub.js accepts a CFI in its resize event, but its published type omits it.
          const resize = rendition?.resize as ((width: number, height: number, cfi?: string) => void) | undefined;
          resize?.call(rendition, width, height, epubLocationRef.current?.cfi);
        };
        resizeObserver = new ResizeObserver(resizeViewport);
        resizeObserver.observe(container);
        rendition.on('relocated', (location: EpubLocation) => {
          if (cancelled || !location.start) return;
          if (!hasRelocated) {
            hasRelocated = true;
            initialLayoutFrame = requestAnimationFrame(resizeViewport);
            const scroller = scrollsVertically ? container.querySelector<HTMLElement>('.epub-container') : null;
            if (scroller && surface) {
              const updateScrollbarInset = () => {
                surface.style.setProperty('--reader-scrollbar-inset', `${scroller.offsetWidth - scroller.clientWidth}px`);
              };
              scrollbarObserver = new ResizeObserver(updateScrollbarInset);
              scrollbarObserver.observe(scroller);
              updateScrollbarInset();
            }
          }
          setEpubSection(location.start.href);
          const index = location.start.index;
          const chapter = chapters.indexOf(index);
          const nextChapter = chapter >= 0 ? chapter + 1 : chapters.findIndex(section => section > index);
          const previousChapter = chapter >= 0 ? chapter - 1 : (nextChapter < 0 ? chapters.length : nextChapter) - 1;
          adjacentChapter.current = { previous: chapters[previousChapter], next: chapters[nextChapter] };
          setEpubAtStart(adjacentChapter.current.previous === undefined);
          setEpubAtEnd(adjacentChapter.current.next === undefined);
          setEpubReflowing(false);
          setEpubReady(true);
          setEpubLoading(false);
          const pages = Math.max(1, location.start.displayed.total);
          const scroller = scrollsVertically ? container.querySelector<HTMLElement>('.epub-container') : null;
          const scrollRange = scroller ? scroller.scrollHeight - scroller.clientHeight : 0;
          const chapterProgress = scroller
            ? scrollRange > 0 ? fraction(scroller.scrollTop / scrollRange) : 0
            : fraction((location.start.displayed.page - 1) / Math.max(1, pages - 1));
          setEpubBookmarkLocation(location.start.cfi ? {
            format: 'epub',
            cfi: location.start.cfi,
            chapter: chapter >= 0 ? { number: chapter + 1, progress: chapterProgress } : undefined,
          } : null);
          const position: Extract<ReaderPosition, { format: 'epub' }> = {
            version: 1, format: 'epub', cfi: location.start.cfi,
            approximateProgress: location.atEnd ? 1 : Math.min(1, Math.max(0, (location.start.index + chapterProgress) / Math.max(1, spine.length))),
          };
          setEpubPosition({
            chapter: chapter + 1,
            total: chapters.length,
            progress: position.approximateProgress,
          });
          if (!epubLocationRef.current || (restorationComplete && epubInteractionRef.current)) epubLocationRef.current = position;
          if (restorationComplete && epubInteractionRef.current && !bookmarkJump.current) onPosition(position);
        });
        await rendition.started;
        if (cancelled) return;
        // Metadata can override the constructor spread setting during startup.
        rendition.spread(!fixedLayout && epubMode === 'spread' ? 'auto' : 'none', 600);
        if (!fixedLayout) {
          appliedAppearance.current = appearanceRef.current;
          applyEpubAppearance(rendition, appliedAppearance.current, scrollsVertically);
        }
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

      } catch (err) {
        if (cancelled) return;
        setEpubError(err instanceof Error ? err.message : 'Could not open this EPUB file.');
        setEpubLoading(false);
      }
    };

    container.addEventListener('wheel', markScrollInteraction, { passive: true });
    container.addEventListener('touchmove', markScrollInteraction, { passive: true });
    container.addEventListener('pointerdown', markScrollInteraction);
    window.addEventListener('keydown', handleOuterReadingKey, true);
    void loadEpub();

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      scrollbarObserver?.disconnect();
      surface?.style.removeProperty('--reader-scrollbar-inset');
      cancelAnimationFrame(initialLayoutFrame);
      container.removeEventListener('wheel', markScrollInteraction);
      container.removeEventListener('touchmove', markScrollInteraction);
      container.removeEventListener('pointerdown', markScrollInteraction);
      window.removeEventListener('keydown', handleOuterReadingKey, true);
      if (epubRenditionRef.current === rendition) epubRenditionRef.current = null;
      rendition?.destroy();
      if (epubBookRef.current === book) epubBookRef.current = null;
      book?.destroy();
    };
  }, [fileUrl, enabled, epubLoadAttempt, onPosition, initialPosition, epubMode]);

  const { fontSize, lineSpacing, typeface, readingWidth } = settings;
  useEffect(() => {
    const rendition = epubRenditionRef.current;
    const applied = appliedAppearance.current;
    if (!epubReady || !rendition || epubFixedLayoutRef.current ||
      (applied?.fontSize === fontSize && applied.lineSpacing === lineSpacing &&
        applied.typeface === typeface && applied.readingWidth === readingWidth)) return;

    const cfi = epubLocationRef.current?.cfi;
    epubInteractionRef.current = false;
    appliedAppearance.current = appearanceRef.current;
    applyEpubAppearance(rendition, appliedAppearance.current, epubMode === 'single');
    if (cfi) void rendition.display(cfi).catch(() => {
      if (epubRenditionRef.current === rendition) setEpubPositionWarning('Could not restore the exact location after changing the reading settings.');
    });
  }, [epubReady, fontSize, lineSpacing, typeface, epubMode, readingWidth]);

  const turnEpubChapter = useCallback(async (direction: 'previous' | 'next') => {
    const rendition = epubRenditionRef.current;
    const target = adjacentChapter.current[direction];
    if (!rendition || target === undefined) return;
    try {
      epubInteractionRef.current = true;
      await rendition.display(target);
    } catch {
      setEpubPositionWarning('Could not open the requested chapter.');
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

  const goToEpubBookmark = useCallback(async (cfi: string) => {
    const rendition = epubRenditionRef.current;
    const book = epubBookRef.current;
    if (!rendition || !book || bookmarkJump.current) return false;
    bookmarkJump.current = true;
    try {
      if (!await book.getRange(cfi) || epubRenditionRef.current !== rendition) return false;
      epubInteractionRef.current = false;
      await rendition.display(cfi);
      if (epubRenditionRef.current !== rendition) return false;
      epubLocationRef.current = { format: 'epub', version: 1, cfi, approximateProgress: 0 };
      return true;
    } catch {
      return false;
    } finally {
      bookmarkJump.current = false;
    }
  }, []);

  const seekEpubProgress = useCallback(async (ratio: number) => {
    const rendition = epubRenditionRef.current;
    const count = epubSpineSize.current;
    if (!rendition || !count || bookmarkJump.current) return;
    const position = ratio * count;
    const index = Math.min(count - 1, Math.floor(position));
    bookmarkJump.current = true;
    epubInteractionRef.current = false;
    try {
      await rendition.display(index);
      if (epubRenditionRef.current !== rendition) return;
      const viewport = epubViewerRef.current?.querySelector<HTMLElement>('.epub-container');
      const offset = position - index;
      if (viewport) {
        const direction = getComputedStyle(viewport).direction === 'rtl' ? -1 : 1;
        viewport.scrollTo({
          top: (viewport.scrollHeight - viewport.clientHeight) * offset,
          left: direction * (viewport.scrollWidth - viewport.clientWidth) * offset,
          behavior: 'instant',
        });
      }
      epubInteractionRef.current = true;
      bookmarkJump.current = false;
      await rendition.reportLocation();
    } catch {
      if (epubRenditionRef.current === rendition) setEpubPositionWarning('Could not move to the requested reading position.');
    } finally {
      bookmarkJump.current = false;
    }
  }, []);

  const getEpubBookmarkPercent = useCallback((cfi: string, chapterProgress = 0) => {
    const book = epubBookRef.current;
    if (!book || !epubSpineSize.current) return null;
    try {
      const section = book.spine.get(cfi);
      return section ? fraction((section.index + chapterProgress) / epubSpineSize.current) * 100 : null;
    } catch {
      return null;
    }
  }, []);

  return { seekEpubProgress, getEpubBookmarkPercent, epubBookmarkLocation, goToEpubBookmark, epubMode, setEpubMode, epubFixedLayout, epubReady, epubLoading, epubReflowing, epubError, setEpubLoadAttempt, epubPosition, epubAtStart, epubAtEnd,
    epubViewerRef, epubPositionWarning, turnEpubChapter, epubContents, epubSection, goToEpubSection };
}
