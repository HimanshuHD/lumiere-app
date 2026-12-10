import 'pdfjs-dist/web/pdf_viewer.css';
import './pdf-viewer.css';
import './reader-workspace.css';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, ChevronLeft, ChevronRight, Maximize, Moon, MoveHorizontal, MoveVertical, Sun, ZoomIn, ZoomOut } from 'lucide-react';
import { pdfPageGap, usePdfController, type PdfViewerProps } from '@/features/reader/pdf';
import { Tooltip } from '@/shared/ui/tooltip';
import { ReaderLoading } from './ReaderLoading';
import { PdfPageCanvas } from './PdfPageCanvas';

const wheelTurnThreshold = 36;
const wheelGestureGap = 180;

function PdfNumberInput({ label, value, onCommit, suffix, suffixLabel, digits = 3 }: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  suffix?: string;
  suffixLabel?: string;
  digits?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  function commit() {
    const text = draft?.trim();
    if (text && /^-?\d+(\.\d+)?$/.test(text)) onCommit(Number(text));
    setDraft(null);
  }

  return (
    <label className="reader-number-field">
      <input type="text" inputMode="numeric" aria-label={label} value={draft ?? value} style={{ inlineSize: `${digits + 0.25}ch` }}
        onFocus={event => event.currentTarget.select()}
        onChange={event => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={event => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          }
          if (event.key === 'Escape' && draft !== null) {
            event.stopPropagation();
            setDraft(null);
          }
        }} />
      {suffix && <span aria-hidden="true">{suffix}</span>}
      {suffixLabel && <span className="sr-only">{suffixLabel}</span>}
    </label>
  );
}

export function PdfViewer(props: PdfViewerProps & {
  controlsTarget?: HTMLElement | null;
  dark?: boolean;
  onToggleTheme?: () => void;
  requestedPage?: { page: number; bookmark?: boolean } | null;
  onPageChange?: (page: number, total: number) => void;
}) {
  const { url, title, controlsTarget, dark, onToggleTheme, requestedPage, onPageChange } = props;
  const embedded = controlsTarget !== undefined;
  const viewerLayout = embedded ? 'h-full min-h-0' : 'h-[calc(100vh-7rem)]';
  const pdf = usePdfController(props);
  const { document, page, totalPages, target, spread, continuous, columns, rowStart, rowEnd, zoom, viewport, areaRef, goToPage, pageOffset } = pdf;
  const listRef = useRef<HTMLDivElement>(null);
  const [hasVerticalScrollbar, setHasVerticalScrollbar] = useState(false);
  const lastRequest = useRef<typeof requestedPage>(null);
  const anchor = useRef<{ target: typeof target; viewport: typeof viewport; row: number; top: number; height: number; offset: number }>();
  const restoredScrollTop = useRef<number>();
  const turnDirection = useRef<-1 | 1>();
  const wheelGesture = useRef({ lastEvent: -Infinity, distance: 0, turned: false });
  const [busyPages, setBusyPages] = useState<Set<number>>(() => new Set());
  const firstRow = continuous ? 1 : rowStart;
  const rows = useMemo(() => {
    const count = continuous ? Math.ceil(totalPages / columns) : totalPages ? 1 : 0;
    return Array.from({ length: count }, (_, index) => {
      const start = firstRow + index * columns;
      return Array.from({ length: Math.min(columns, totalPages - start + 1) }, (_, offset) => start + offset);
    });
  }, [columns, continuous, firstRow, totalPages]);

  useLayoutEffect(() => {
    const area = areaRef.current;
    const list = listRef.current;
    if (!embedded || !document || !area || !list) return;
    const measure = () => setHasVerticalScrollbar(area.scrollHeight > area.clientHeight + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    observer.observe(list);
    measure();
    return () => observer.disconnect();
  }, [areaRef, document, embedded]);

  useLayoutEffect(() => {
    if (totalPages) onPageChange?.(page, totalPages);
  }, [page, totalPages, onPageChange]);

  useEffect(() => {
    if (!document || !requestedPage || lastRequest.current === requestedPage) return;
    lastRequest.current = requestedPage;
    goToPage(requestedPage.page, true, requestedPage.bookmark);
  }, [document, requestedPage, goToPage]);

  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area || !viewport.width) return;
    const previous = anchor.current;
    const newTarget = previous?.target !== target;
    const active = newTarget ? target.page : page;
    const row = Math.floor((active - 1) / columns);
    const item = listRef.current?.children.item(continuous ? row : 0) as HTMLElement | null;
    const slot = item?.querySelector<HTMLElement>(`[data-pdf-page="${active}"]`);
    if (!item || !slot) return;
    const top = continuous ? item.offsetTop : 0;
    const height = slot.offsetHeight;
    const offset = newTarget ? target.offset : previous?.row === row ? previous.offset : pageOffset.current;
    if (newTarget || previous?.viewport !== viewport || (previous.row === row && (top !== previous.top || height !== previous.height))) {
      area.scrollTop = top + Math.min(Math.max(0, height - 1), offset * height);
      restoredScrollTop.current = area.scrollTop;
      if (newTarget || previous?.viewport !== viewport) area.scrollLeft = Math.max(0, (area.scrollWidth - area.clientWidth) / 2);
    }
    anchor.current = { target, viewport, row, top, height, offset };
    if (previous?.row !== row && turnDirection.current && item) {
      const direction = turnDirection.current;
      turnDirection.current = undefined;
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        item.animate([{ transform: `translateY(${direction * 18}px)`, opacity: 0.65 }, { transform: 'none', opacity: 1 }],
          { duration: 170, easing: 'ease-out' });
      }
    }
  }, [areaRef, columns, continuous, page, pageOffset, pdf.sizes, target, viewport]);

  useEffect(() => {
    const area = areaRef.current;
    if (!area || continuous || pdf.scaleMode !== 'page') return;

    function handleWheel(event: WheelEvent) {
      const { deltaMode, deltaX, deltaY } = event;
      if (!area || !isFittedPage(area) || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
        event.shiftKey || Math.abs(deltaY) <= Math.abs(deltaX)) return;
      event.preventDefault();

      // Trackpad inertia emits more wheel events after the gesture has already turned a page.
      const gesture = wheelGesture.current;
      if (event.timeStamp - gesture.lastEvent > wheelGestureGap) {
        gesture.distance = 0;
        gesture.turned = false;
      }
      gesture.lastEvent = event.timeStamp;
      if (gesture.turned) return;

      const unit = deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
        : deltaMode === WheelEvent.DOM_DELTA_PAGE ? area.clientHeight : 1;
      gesture.distance += deltaY * unit;
      if (Math.abs(gesture.distance) < wheelTurnThreshold) return;
      gesture.turned = true;
      turnPage(gesture.distance < 0 ? -1 : 1, true);
    }

    area.addEventListener('wheel', handleWheel, { passive: false });
    return () => area.removeEventListener('wheel', handleWheel);
  });

  const areaWidthReady = viewport.width > 0;
  if (!document) {
    return (
      <div className={`relative flex items-center justify-center px-4 ${viewerLayout}`}>
        {pdf.error ? <div className="text-center">
          <p role="alert">Failed to load PDF. {pdf.error}</p>
          <button type="button" className="mt-3 underline" onClick={pdf.retry}>Retry loading PDF</button>
          <a href={url} target="_blank" rel="noopener noreferrer" className="ml-4 underline">Open in new tab</a>
        </div> : <ReaderLoading format="pdf" overlay />}
      </div>
    );
  }

  function activateVisiblePage() {
    const area = areaRef.current;
    const pages = listRef.current?.children;
    if (!area || !pages?.length || area.scrollTop === restoredScrollTop.current) return;
    restoredScrollTop.current = undefined;
    // Resize and restore scroll events must not be persisted as user movement.
    if (area.clientWidth !== viewport.width || area.clientHeight !== viewport.height) return;
    let low = 0;
    if (continuous) {
      let high = pages.length - 1;
      const readingEdge = area.scrollTop + pdfPageGap;
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        const item = pages[middle] as HTMLElement;
        if (item.offsetTop + item.offsetHeight > readingEdge) high = middle;
        else low = middle + 1;
      }
    }
    const firstPage = continuous ? low * columns + 1 : rowStart;
    const visiblePage = page >= firstPage && page < firstPage + columns ? page : firstPage;
    const item = pages.item(low) as HTMLElement;
    const slot = item.querySelector<HTMLElement>(`[data-pdf-page="${visiblePage}"]`);
    if (!slot?.offsetHeight) return;
    const offset = Math.min(1, Math.max(0, (area.scrollTop - (continuous ? item.offsetTop : 0)) / slot.offsetHeight));
    if (anchor.current?.row === Math.floor((visiblePage - 1) / columns)) anchor.current.offset = offset;
    goToPage(visiblePage, false, false, offset);
  }

  function isFittedPage(area: HTMLDivElement) {
    return !continuous && pdf.scaleMode === 'page' &&
      area.scrollHeight <= area.clientHeight + 1 && area.scrollWidth <= area.clientWidth + 1;
  }

  function turnPage(direction: -1 | 1, animate: boolean) {
    if (direction === -1 ? rowStart <= 1 : rowEnd >= totalPages) return;
    if (animate) turnDirection.current = direction;
    goToPage(direction === -1 ? rowStart - columns : rowEnd + 1);
  }

  function handleReadingKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const { clientWidth, scrollWidth } = event.currentTarget;
    const canPan = pdf.scaleMode === 'manual' && scrollWidth > clientWidth;
    const fittedPage = isFittedPage(event.currentTarget);
    const previous = (!canPan && event.key === 'ArrowLeft') || (!continuous && event.key === 'PageUp') ||
      (fittedPage && event.key === 'ArrowUp');
    const next = (!canPan && event.key === 'ArrowRight') || (!continuous && event.key === 'PageDown') ||
      (fittedPage && event.key === 'ArrowDown');

    if (event.key === 'Home') goToPage(1);
    else if (event.key === 'End') goToPage(totalPages);
    else if (previous) turnPage(-1, fittedPage);
    else if (next) turnPage(1, fittedPage);
    else return;
    event.preventDefault();
  }

  const viewControls = [
    { label: 'Fit width', Icon: MoveHorizontal, active: pdf.scaleMode === 'width', action: () => pdf.changeView({ mode: 'width' }) },
    { label: 'Fit page', Icon: Maximize, active: pdf.scaleMode === 'page', action: () => pdf.changeView({ mode: 'page' }) },
    { label: 'Two-page view', Icon: BookOpen, active: spread, action: () => pdf.toggleLayout('spread') },
    { label: 'Continuous scroll', Icon: MoveVertical, active: continuous, action: () => pdf.toggleLayout('continuous') },
  ];
  const rail = (
    <div className={embedded ? 'reader-fit-rail' : 'reader-standalone-fit'}
      style={embedded && hasVerticalScrollbar ? { insetInlineEnd: `calc(var(--reader-control-inset) + ${viewport.gutter}px)` } : undefined} role="group" aria-label="PDF view controls">
      {viewControls.map(({ label, Icon, active, action }) => (
        <button key={label} type="button" className="reader-fit-button" aria-label={label}
          onClick={action} aria-pressed={active}>
          <Icon aria-hidden="true" />
          {embedded ? <Tooltip label={label} /> : <span>{label}</span>}
        </button>
      ))}
      {onToggleTheme && (
        <button type="button" className="reader-fit-button" onClick={onToggleTheme}
          aria-label={dark ? 'Switch to light reader theme' : 'Switch to dark reader theme'}>
          {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          {embedded ? <Tooltip label={dark ? 'Light mode' : 'Dark mode'} /> : <span>{dark ? 'Light mode' : 'Dark mode'}</span>}
        </button>
      )}
    </div>
  );
  const canTurnBack = rowStart > 1;
  const canTurnForward = rowEnd < totalPages;
  const controls = (
    <div className="reader-pdf-navigation">
      <div className="reader-page-controls" role="group" aria-label="PDF page navigation">
        <button type="button" aria-label="Previous PDF page" className="reader-icon-button" disabled={!canTurnBack}
          onClick={() => goToPage(rowStart - columns)}>
          <ChevronLeft aria-hidden="true" className="h-4 w-4" />
        </button>
        <div className="reader-page-number">
          <PdfNumberInput label="Current PDF page" value={page} onCommit={goToPage}
            digits={Math.max(2, String(totalPages).length)} suffix={` / ${totalPages}`} suffixLabel={`Total pages: ${totalPages}`} />
        </div>
        <button type="button" aria-label="Next PDF page" className="reader-icon-button" disabled={!canTurnForward}
          onClick={() => goToPage(rowEnd + 1)}>
          <ChevronRight aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
      <div className="reader-page-controls" role="group" aria-label="PDF zoom">
        <button type="button" aria-label="Zoom out" className="reader-icon-button" disabled={zoom <= pdf.minZoom}
          onClick={() => pdf.changeZoom(zoom - 0.2)}>
          <ZoomOut aria-hidden="true" className="h-4 w-4" />
        </button>
        <div className="reader-page-number">
          <PdfNumberInput label="PDF zoom percentage" value={Math.round(zoom * 100)} suffix="%"
            onCommit={percent => pdf.changeZoom(percent / 100)} />
        </div>
        <button type="button" aria-label="Zoom in" className="reader-icon-button" disabled={zoom >= 3}
          onClick={() => pdf.changeZoom(zoom + 0.2)}>
          <ZoomIn aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className={`reader-pdf relative flex flex-col ${viewerLayout}`} role="region"
      aria-busy={!areaWidthReady || busyPages.has(page)} aria-label={`${title} PDF reader`}>
      {embedded ? controlsTarget && createPortal(controls, controlsTarget) : controls}
      {rail}
      <div className="reader-pdf-scroll-frame">
        <div ref={areaRef} className="reader-pdf-scrollport min-h-0 flex-1 overflow-auto" data-fit={pdf.scaleMode}
          tabIndex={0} role="region" aria-label="PDF reading area" onScroll={activateVisiblePage} onKeyDown={handleReadingKeys}>
          <div ref={listRef} className="pdf-page-list" data-layout={continuous ? 'continuous' : 'paged'} style={{ gap: pdfPageGap }}>
            {rows.map((row, index) => {
              const last = continuous && index === rows.length - 1;
              const rowScale = pdf.scaleForRow(row);
              const rowHeight = Math.max(...row.map(number => (pdf.sizes[number] ?? pdf.defaultSize).height)) * rowScale;
              return (
                <div className="pdf-page-row" key={row[0]} style={{
                  gap: pdfPageGap,
                  marginBottom: last ? Math.max(0, viewport.height - rowHeight) : undefined,
                }}>
                  {row.map(number => {
                    const size = pdf.sizes[number] ?? pdf.defaultSize;
                    const render = areaWidthReady && !!pdf.sizes[number] && number >= pdf.visibleStart && number <= pdf.visibleEnd;
                    return (
                      <div className="pdf-page-slot" key={number} data-pdf-page={number}
                        style={{ width: size.width * rowScale, height: size.height * rowScale }}>
                        {render && <PdfPageCanvas document={document} page={number} scale={rowScale}
                          onNavigate={goToPage} onOpened={props.onOpened}
                          onBusy={busy => setBusyPages(current => {
                            if (current.has(number) === busy) return current;
                            const next = new Set(current);
                            if (busy) next.add(number); else next.delete(number);
                            return next;
                          })} />}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
