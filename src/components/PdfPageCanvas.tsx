import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { PdfPageLayers, PdfRenderQueue } from '@/features/reader/pdf';

export function PdfPageCanvas({ document, page, scale, onNavigate, onOpened, onBusy }: {
  document: PDFDocumentProxy;
  page: number;
  scale: number;
  onNavigate: (page: number) => void;
  onOpened?: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const links = useRef<HTMLDivElement>(null);
  const queue = useRef<PdfRenderQueue>();
  const callbacks = useRef({ onNavigate, onOpened, onBusy });
  callbacks.current = { onNavigate, onOpened, onBusy };
  const [hasText, setHasText] = useState<boolean | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const queueInstance = new PdfRenderQueue();
    queue.current = queueInstance;
    return () => { void queueInstance.dispose(); };
  }, []);

  useEffect(() => {
    if (!canvas.current || !queue.current || scale <= 0) return;
    const layers = new PdfPageLayers(document, () => ({
      page: element.current, text: text.current, links: links.current,
    }), number => callbacks.current.onNavigate(number), setHasText, setLinkError);
    let active = true;
    void queue.current.request({ document, page, scale, canvas: canvas.current, layers,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2), maxPixels: 6_000_000 }, {
      onStart: () => {
        if (!active) return;
        callbacks.current.onBusy(true);
        setError(null);
        setLinkError(null);
        setHasText(null);
      },
      onFinish: () => { if (active) callbacks.current.onBusy(false); },
      onRendered: () => { if (active) callbacks.current.onOpened?.(); },
      onError: cause => { if (active) setError(cause instanceof Error ? cause.message : 'Could not render this PDF page.'); },
    });
    return () => { active = false; callbacks.current.onBusy(false); };
  }, [document, page, scale, attempt]);

  return (
    <div ref={element} className="pdf-page">
      <canvas ref={canvas} aria-hidden="true" className="block" />
      <div ref={text} />
      <div ref={links} />
      {error && <div className="pdf-page-notice" role="alert">
        <p>Could not render this PDF page. {error}</p>
        <button type="button" className="underline" onClick={() => setAttempt(current => current + 1)}>Retry rendering page</button>
      </div>}
      {hasText === false && <p role="status" className="sr-only">This page has no extractable text. It may be an image; text selection and screen-reader text are unavailable.</p>}
      {linkError && <p role="alert" className="pdf-page-notice">{linkError}</p>}
    </div>
  );
}
