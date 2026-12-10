import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { parsePosition, fraction, type PdfLayout, type PdfView, type ReaderPosition } from '@/domain/reading-position';
import { PdfSession } from './pdf-session';
import { destinationPage } from './pdf-links';

export type PdfSize = { width: number; height: number };
export interface PdfContentsEntry { title: string; page: number | null; children: PdfContentsEntry[] }

export interface PdfViewerProps {
  url: string;
  title: string;
  initialProgress?: number;
  initialPosition?: ReaderPosition | null;
  onOpened?: () => void;
  onContentsChange?: (entries: PdfContentsEntry[]) => void;
  onPositionChange?: (position: Extract<ReaderPosition, { format: 'pdf' }>, percent: number) => void;
}

const defaultSize = { width: 612, height: 792 };
const maxZoom = 3;
export const pdfPageGap = 12;

async function readContents(document: PDFDocumentProxy): Promise<PdfContentsEntry[]> {
  const outline = await document.getOutline();
  if (!outline) return [];
  async function map(items: NonNullable<typeof outline>): Promise<PdfContentsEntry[]> {
    return Promise.all(items.map(async item => ({
      title: item.title,
      page: await destinationPage(document, item.dest).catch(() => null),
      children: await map(item.items),
    })));
  }
  return map(outline);
}

export function usePdfController({ url, initialProgress = 0, initialPosition, onContentsChange, onPositionChange }: PdfViewerProps) {
  const initial = useRef({ progress: initialProgress, position: parsePosition(initialPosition) }).current;
  const saved = initial.position?.format === 'pdf' ? initial.position : null;
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState(1);
  const currentPage = useRef(1);
  const pageOffset = useRef(0);
  const bookmarkPage = useRef<number | null>(null);
  const hasLoaded = useRef(false);
  const [layout, setLayout] = useState<PdfLayout>(saved?.layout ?? { spread: false, continuous: true });
  const [view, setView] = useState<PdfView>(saved?.view ?? { mode: 'manual', scale: 1 });
  const { spread, continuous } = layout;
  const scaleMode = view.mode;
  const [target, setTarget] = useState({ page: 1, offset: 0 });
  const [sizes, setSizes] = useState<Record<number, PdfSize>>({});
  const [viewport, setViewport] = useState({ width: 0, height: 0, gutter: 0 });
  const areaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const session = new PdfSession(cause => console.error('PDF cleanup failed:', cause));
    setDocument(null);
    setError(null);
    setSizes({});
    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
        const pdf = await session.load(() => pdfjs.getDocument(url));
        if (!pdf || !active) return;
        const restored = Math.min(pdf.numPages, hasLoaded.current ? currentPage.current
          : saved?.page ?? Math.round(fraction(initial.progress) * (pdf.numPages - 1)) + 1);
        if (!hasLoaded.current) pageOffset.current = restored === saved?.page ? saved.pageOffset ?? 0 : 0;
        hasLoaded.current = true;
        currentPage.current = restored;
        setPage(restored);
        setTarget({ page: restored, offset: pageOffset.current });
        setDocument(pdf);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Failed to load PDF');
      }
    })();
    return () => { active = false; void session.dispose(); };
  }, [url, attempt, initial, saved]);

  useEffect(() => {
    if (!document || !onContentsChange) return;
    let active = true;
    void readContents(document).then(entries => { if (active) onContentsChange(entries); })
      .catch(() => { if (active) onContentsChange([]); });
    return () => { active = false; };
  }, [document, onContentsChange]);

  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!document || !area) return;
    const measure = () => setViewport({ width: area.clientWidth, height: area.clientHeight,
      gutter: (area.offsetWidth - area.clientWidth) / 2 });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => observer.disconnect();
  }, [document]);

  const totalPages = document?.numPages ?? 0;
  const columns = spread ? 2 : 1;
  const rowStart = page - (page - 1) % columns;
  const rowEnd = Math.min(totalPages, rowStart + columns - 1);
  const fitPages = [rowStart, ...(spread && rowStart < totalPages ? [rowStart + 1] : [])];
  const visibleStart = continuous ? Math.max(1, rowStart - columns) : rowStart;
  const visibleEnd = continuous ? Math.min(totalPages, rowEnd + columns) : rowEnd;
  const fitKey = fitPages.join(',');

  useEffect(() => {
    if (!document) return;
    let active = true;
    const requested = new Set(fitKey.split(',').map(Number));
    for (let number = visibleStart ?? 1; number <= (visibleEnd ?? 0); number++) requested.add(number);
    const missing = [...requested].filter(number => number && !sizes[number]);
    if (missing.length) {
      void Promise.allSettled(missing.map(async number => {
        const item = await document.getPage(number);
        const { width, height } = item.getViewport({ scale: 1 });
        return [number, { width, height }] as const;
      })).then(results => {
        if (!active) return;
        const measured = results.map((result, index) => result.status === 'fulfilled' ? result.value : [missing[index], defaultSize] as const);
        if (measured.length) setSizes(current => ({ ...current, ...Object.fromEntries(measured) }));
      });
    }
    return () => { active = false; };
  }, [document, fitKey, sizes, visibleStart, visibleEnd]);

  function rowFit(row: number[]) {
    const measured = row.map(number => sizes[number] ?? defaultSize);
    const width = measured.reduce((sum, item) => sum + item.width, 0);
    const height = Math.max(...measured.map(item => item.height));
    // Leave one CSS pixel for rounding at fractional device scales.
    const widthFit = Math.min(maxZoom, Math.max(1, viewport.width - (row.length - 1) * pdfPageGap - 1) / width);
    return { width: widthFit, page: Math.min(widthFit, Math.max(1, viewport.height - 1) / height) };
  }

  const fit = rowFit(fitPages);
  const minZoom = fit.page;
  const zoom = view.mode === 'manual' ? Math.min(maxZoom, view.scale) : fit[view.mode];
  const scaleForRow = (row: number[]) => view.mode === 'manual' ? zoom : rowFit(row)[view.mode];

  function reportPosition(number: number, nextView = view, nextLayout = layout) {
    if (!totalPages || number === bookmarkPage.current) return;
    onPositionChange?.({ version: 1, format: 'pdf', page: number, view: nextView, layout: nextLayout, ...(pageOffset.current > 0 ? { pageOffset: pageOffset.current } : {}) },
      totalPages === 1 ? 1 : (number - 1) / (totalPages - 1));
  }

  function goToPage(number: number, scroll = true, bookmark = false, offset = 0) {
    if (!totalPages || !Number.isFinite(number)) return;
    const next = Math.min(totalPages, Math.max(1, Math.trunc(number)));
    if (bookmark) bookmarkPage.current = next;
    // A bookmark jump is a peek. Manual scrolling, including on that same page, resumes tracking.
    else if (next !== currentPage.current || (!scroll && offset !== pageOffset.current)) bookmarkPage.current = null;
    if (scroll) setTarget({ page: next, offset });
    if (next === currentPage.current && offset === pageOffset.current) return;
    pageOffset.current = offset;
    currentPage.current = next;
    setPage(next);
    reportPosition(next);
  }

  function changeZoom(scale: number) {
    if (!Number.isFinite(scale)) return;
    const next = Math.min(maxZoom, Math.max(minZoom, scale));
    changeView({ mode: 'manual', scale: next });
  }

  function changeView(next: PdfView) {
    setView(next);
    reportPosition(currentPage.current, next);
    setTarget({ page: currentPage.current, offset: pageOffset.current });
  }

  function toggleLayout(mode: keyof PdfLayout) {
    const next = { ...layout, [mode]: !layout[mode] };
    setLayout(next);
    reportPosition(currentPage.current, view, next);
    setTarget({ page: currentPage.current, offset: pageOffset.current });
  }

  return { document, error, retry: () => setAttempt(current => current + 1), areaRef, viewport, totalPages, page, target,
    spread, continuous, columns, rowStart, rowEnd, pageOffset, toggleLayout, visibleStart, visibleEnd, sizes, defaultSize, scaleMode, changeView, minZoom, zoom, scaleForRow, changeZoom, goToPage };
}
