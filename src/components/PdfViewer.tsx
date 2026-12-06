import 'pdfjs-dist/web/pdf_viewer.css';
import './pdf-viewer.css';
import './reader-workspace.css';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Loader2, ZoomIn, ZoomOut, MoveHorizontal } from 'lucide-react';
import { usePdfController, type PdfViewerProps } from '@/features/reader/pdf';

export function PdfViewer(props: PdfViewerProps & { controlsTarget?: HTMLElement | null }) {
  const { url, title, controlsTarget } = props;
  const embedded = controlsTarget !== undefined;
  const viewerLayout = embedded ? 'h-full min-h-0' : 'h-[calc(100vh-7rem)]';
  const { pageRef, textRef, linksRef, hasText, linkError, canvasRef, canvasAreaRef, pageNum, totalPages, displayScale, fitMode, fitToWidth, loading, error, rendering, renderError, setLoadAttempt, setRenderAttempt, adjustZoom, goToPage } = usePdfController(props);
  if (loading) {
    return (
      <div className={`flex items-center justify-center ${viewerLayout}`}>
        <div className="flex flex-col items-center gap-3">
          <Loader2 aria-hidden="true" className="w-8 h-8 text-amber-700 animate-spin" />
          <p className="text-sm text-stone-600">Loading PDF...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={`flex items-center justify-center px-4 ${viewerLayout}`}>
        <div className="text-center max-w-md">
          <p role="alert" className="text-red-600 text-sm font-medium mb-2">Failed to load PDF</p>
          <p className="text-stone-600 text-xs">{error}</p>
          <button
            onClick={() => setLoadAttempt((attempt) => attempt + 1)}
            className="block mx-auto mt-4 px-4 py-2 rounded-lg bg-amber-700 text-white text-sm hover:bg-amber-800"
          >
            Retry loading PDF
          </button>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 mt-4 px-4 py-2 text-sm font-medium text-white bg-amber-700 hover:bg-amber-800 rounded-lg transition-all"
          >
            Open in new tab
          </a>
        </div>
      </div>
    );
  }

  const fitWidth = (
    <button type="button" onClick={fitToWidth} aria-pressed={fitMode === 'width'}
      className={embedded ? 'reader-fit-button' : 'min-h-11 rounded px-2 text-xs text-stone-700 hover:bg-stone-100 aria-pressed:bg-stone-200'}>
      {embedded && <MoveHorizontal aria-hidden="true" className="h-4 w-4" />}
      Fit width
    </button>
  );
  const controls = (
    <div className={embedded ? 'reader-pdf-navigation' : 'flex flex-wrap items-center justify-center gap-1 border-b border-stone-200 bg-white px-1 py-2 sm:gap-3'}>
      <div className="reader-page-controls" role="group" aria-label="PDF page navigation">
        <button type="button" onClick={() => goToPage(pageNum - 1)} aria-label="Previous PDF page"
          disabled={pageNum <= 1} className="reader-icon-button">
          <ChevronLeft aria-hidden="true" className="h-4 w-4" />
        </button>
        <span className="reader-page-number">{pageNum} / {totalPages}</span>
        <button type="button" onClick={() => goToPage(pageNum + 1)} aria-label="Next PDF page"
          disabled={pageNum >= totalPages} className="reader-icon-button">
          <ChevronRight aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
      <div className="reader-page-controls" role="group" aria-label="PDF zoom">
        <button type="button" onClick={() => adjustZoom(-0.2)} aria-label="Zoom out" className="reader-icon-button">
          <ZoomOut aria-hidden="true" className="h-4 w-4" />
        </button>
        <span className="reader-page-number">{Math.round(displayScale * 100)}%</span>
        <button type="button" onClick={() => adjustZoom(0.2)} aria-label="Zoom in" className="reader-icon-button">
          <ZoomIn aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
      {!embedded && fitWidth}
    </div>
  );

  return (
    <div className={`relative flex flex-col ${viewerLayout}`} role="region"
      aria-busy={rendering} aria-label={`${title} PDF reader`}>
      {embedded ? controlsTarget && createPortal(controls, controlsTarget) : controls}
      {embedded && <div className="reader-fit-rail" role="group" aria-label="PDF page fit">{fitWidth}</div>}

      {renderError && (
        <div role="alert" className="bg-red-50 border-b border-red-200 p-3 text-sm text-red-800 text-center">
          <p>Could not render this PDF page: {renderError}</p>
          <button
            onClick={() => setRenderAttempt((attempt) => attempt + 1)}
            className="mt-2 rounded-lg bg-red-700 px-3 py-1.5 text-white hover:bg-red-600"
          >
            Retry rendering page
          </button>
        </div>
      )}
      <div className="h-5 flex-shrink-0">
        {rendering && <p role="status" className="text-center text-xs text-stone-600">Rendering page…</p>}
      </div>

      {hasText === false && !rendering && <p role="status" className="p-2 text-sm text-stone-700">This page has no extractable text. It may be an image; text selection and screen-reader text are unavailable.</p>}
      {linkError && <p role="alert" className="p-2 text-sm text-red-700">{linkError}</p>}
      {/* Coordinated canvas, selectable text and document links */}
      <div ref={canvasAreaRef} className={`reader-pdf-scrollport min-h-0 flex-1 overflow-auto p-4 ${embedded ? '' : 'bg-stone-100'}`}
        tabIndex={0} role="region" aria-label="PDF reading area" style={{ scrollbarGutter: 'stable' }}>
        <div ref={pageRef} className="pdf-page relative mx-auto bg-white shadow-lg" style={{width:"fit-content"}}>
          <canvas ref={canvasRef} aria-hidden="true" className="block" />
          <div ref={textRef} />
          <div ref={linksRef} />
        </div>
      </div>
    </div>
  );
}
