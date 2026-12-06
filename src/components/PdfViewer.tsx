import 'pdfjs-dist/web/pdf_viewer.css';
import './pdf-viewer.css';
import './reader-workspace.css';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, ChevronLeft, ChevronRight, Loader2, Maximize, Moon, MoveHorizontal, MoveVertical, Sun, ZoomIn, ZoomOut } from 'lucide-react';
import { pdfPageGap, usePdfController, type PdfViewerProps } from '@/features/reader/pdf';
import { PdfPageCanvas } from './PdfPageCanvas';

function PdfNumberInput({ label, value, onCommit, suffix }: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  suffix?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="reader-number-field">
      <input type="text" inputMode="numeric" aria-label={label} value={draft ?? value}
        onFocus={event => event.currentTarget.select()}
        onChange={event => setDraft(event.target.value)}
        onBlur={() => {
          if (draft?.trim() && /^-?\d+(\.\d+)?$/.test(draft.trim())) onCommit(Number(draft));
          setDraft(null);
        }}
        onKeyDown={event => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape' && draft !== null) {
            event.stopPropagation();
            setDraft(null);
          }
        }} />
      {suffix && <span aria-hidden="true">{suffix}</span>}
    </label>
  );
}

export function PdfViewer(props: PdfViewerProps & {
  controlsTarget?: HTMLElement | null;
  dark?: boolean;
  onToggleTheme?: () => void;
  requestedPage?: { page: number } | null;
}) {
  const { url, title, controlsTarget, dark, onToggleTheme, requestedPage } = props;
  const embedded = controlsTarget !== undefined;
  const viewerLayout = embedded ? 'h-full min-h-0' : 'h-[calc(100vh-7rem)]';
  const pdf = usePdfController(props);
  const { document, page, totalPages, target, layout, zoom, viewport, areaRef, goToPage } = pdf;
  const listRef = useRef<HTMLDivElement>(null);
  const lastRequest = useRef<typeof requestedPage>(null);
  const lastTarget = useRef<typeof target>();
  const visiblePage = useRef(page);
  visiblePage.current = page;
  const [busyPages, setBusyPages] = useState<Set<number>>(() => new Set());
  const continuous = layout === 'continuous';

  useEffect(() => {
    if (!document || !requestedPage || lastRequest.current === requestedPage) return;
    lastRequest.current = requestedPage;
    goToPage(requestedPage.page);
  }, [document, requestedPage, goToPage]);

  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area || !viewport.width) return;
    const pageToKeep = lastTarget.current === target ? visiblePage.current : target.page;
    lastTarget.current = target;
    const item = listRef.current?.children.item(pageToKeep - 1) as HTMLElement | null;
    area.scrollTop = continuous && item ? item.offsetTop : 0;
    area.scrollLeft = Math.max(0, (area.scrollWidth - area.clientWidth) / 2);
  }, [areaRef, continuous, document, target, viewport.width, viewport.height, zoom]);

  const areaWidthReady = viewport.width > 0;
  if (!document) {
    return (
      <div className={`flex items-center justify-center px-4 ${viewerLayout}`}>
        {pdf.error ? <div className="text-center">
          <p role="alert">Failed to load PDF. {pdf.error}</p>
          <button type="button" className="mt-3 underline" onClick={pdf.retry}>Retry loading PDF</button>
          <a href={url} target="_blank" rel="noopener noreferrer" className="ml-4 underline">Open in new tab</a>
        </div> : <div className="flex flex-col items-center gap-3" role="status">
          <Loader2 aria-hidden="true" className="h-8 w-8 animate-spin" />
          <p>Loading PDF…</p>
        </div>}
      </div>
    );
  }

  function activateVisiblePage() {
    const area = areaRef.current;
    const pages = listRef.current?.children;
    if (!continuous || !area || !pages?.length) return;
    // Find the first page whose bottom is below the viewport's top reading edge.
    let low = 0;
    let high = pages.length - 1;
    const readingEdge = area.scrollTop + pdfPageGap;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      const item = pages[middle] as HTMLElement;
      if (item.offsetTop + item.offsetHeight > readingEdge) high = middle;
      else low = middle + 1;
    }
    pdf.goToPage(low + 1, false);
  }

  const rail = (
    <div className={embedded ? 'reader-fit-rail' : 'reader-standalone-fit'} role="group" aria-label="PDF view controls">
      <button type="button" className="reader-fit-button" onClick={() => pdf.changeFit('width')} aria-pressed={pdf.scaleMode === 'width'}>
        <MoveHorizontal aria-hidden="true" /> <span>Fit width</span>
      </button>
      <button type="button" className="reader-fit-button" onClick={() => pdf.changeFit('page')} aria-pressed={pdf.scaleMode === 'page'}>
        <Maximize aria-hidden="true" /> <span>Fit page</span>
      </button>
      <button type="button" className="reader-fit-button" onClick={() => pdf.changeLayout('spread')} aria-pressed={layout === 'spread'}>
        <BookOpen aria-hidden="true" /> <span>Two-page view</span>
      </button>
      <button type="button" className="reader-fit-button" onClick={() => pdf.changeLayout('continuous')} aria-pressed={continuous}>
        <MoveVertical aria-hidden="true" /> <span>Continuous scroll</span>
      </button>
      {onToggleTheme && (
        <button type="button" className="reader-fit-button" onClick={onToggleTheme}
          aria-label={dark ? 'Switch to light reader theme' : 'Switch to dark reader theme'}>
          {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          <span>{dark ? 'Light mode' : 'Dark mode'}</span>
        </button>
      )}
    </div>
  );
  const pages = continuous ? Array.from({ length: totalPages }, (_, index) => index + 1) : pdf.fitPages;
  const canTurnBack = layout === 'spread' ? pdf.fitPages[0] > 1 : page > 1;
  const spreadEnd = pdf.fitPages[pdf.fitPages.length - 1] ?? page;
  const canTurnForward = layout === 'spread' ? spreadEnd < totalPages : page < totalPages;
  const controls = (
    <div className="reader-pdf-navigation">
      <div className="reader-page-controls" role="group" aria-label="PDF page navigation">
        <button type="button" aria-label="Previous PDF page" className="reader-icon-button" disabled={!canTurnBack}
          onClick={() => pdf.goToPage(layout === 'spread' ? pdf.fitPages[0] - 2 : page - 1)}>
          <ChevronLeft aria-hidden="true" className="h-4 w-4" />
        </button>
        <div className="reader-page-number">
          <PdfNumberInput label="Current PDF page" value={page} onCommit={pdf.goToPage} />
          <span aria-label={`Total pages: ${totalPages}`}> / {totalPages}</span>
        </div>
        <button type="button" aria-label="Next PDF page" className="reader-icon-button" disabled={!canTurnForward}
          onClick={() => pdf.goToPage(layout === 'spread' ? spreadEnd + 1 : page + 1)}>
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
      <div ref={areaRef} className="reader-pdf-scrollport min-h-0 flex-1 overflow-auto"
        tabIndex={0} role="region" aria-label="PDF reading area" onScroll={activateVisiblePage}>
        <div ref={listRef} className="pdf-page-list" data-layout={layout} style={{ gap: pdfPageGap }}>
          {pages.map(number => {
            const size = pdf.sizes[number] ?? pdf.defaultSize;
            const render = areaWidthReady && !!pdf.sizes[number] && number >= (pdf.visibleStart ?? 1) && number <= (pdf.visibleEnd ?? 0);
            const last = continuous && number === totalPages;
            return (
              <div className="pdf-page-slot" key={number} data-pdf-page={number} style={{
                width: size.width * zoom, height: size.height * zoom,
                marginBottom: last ? Math.max(0, viewport.height - size.height * zoom) : undefined,
              }}>
                {render && <PdfPageCanvas document={document} page={number} scale={zoom}
                  onNavigate={pdf.goToPage} onOpened={props.onOpened}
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
      </div>
    </div>
  );
}
