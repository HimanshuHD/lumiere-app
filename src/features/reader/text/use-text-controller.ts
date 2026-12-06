import { useState, useRef, useEffect, useLayoutEffect, useCallback, type MutableRefObject } from 'react';
import type { ReaderPosition } from '@/domain/reading-position';
import { textScrollRange, textScrollProgress } from './scroll';
export function useTextController(chapterCount: number, enabled: boolean, positionReady: boolean, focusMode: boolean, textRestoreRef: MutableRefObject<{chapterIndex: number; chapterProgress: number}>,
  onPosition: (position: Extract<ReaderPosition, {format: 'txt'}>, progress: number) => void, onFlush: () => void) {
  const [chapterIndex, setChapterIndex] = useState(0);
  const [scrollPercent, setScrollPercent] = useState(0);
  const [textReady, setTextReady] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const textTrackingRef = useRef(false);
  const trackedRange = useRef({ start: 0, length: 0 });
  const layoutScroll = useRef<number | null>(null);
  const getTextRange = useCallback(() => {
    const el = contentRef.current;
    if (!el) return { start: 0, length: 0 };
    return textScrollRange(el.getBoundingClientRect().top + window.scrollY, el.scrollHeight,
      window.innerHeight, window.document.documentElement.scrollHeight, toolbarRef.current?.offsetHeight ?? 0);
  }, []);

  // Layout must exist before restoring; suppress scroll-generated saves until finished.
  useLayoutEffect(() => {
    if (!enabled || !positionReady || chapterCount === 0) return;
    let cancelled = false;
    let frame = 0;
    let arrival: MutationObserver | undefined;
    textTrackingRef.current = false;
    layoutScroll.current = null;
    setTextReady(false);
    function restore() {
      frame = requestAnimationFrame(() => {
        const range = getTextRange();
        trackedRange.current = range;
        window.scrollTo({ top: range.start + range.length * textRestoreRef.current.chapterProgress, behavior: 'instant' });
        frame = requestAnimationFrame(() => {
          if (cancelled) return;
          textTrackingRef.current = true;
          setTextReady(true);
        });
      });
    }
    void window.document.fonts.ready.then(() => {
      if (cancelled) return;
      // During arrival the app root is fixed, so window scroll cannot restore the chapter.
      const root = window.document.getElementById('root');
      if (!root?.inert) {
        restore();
        return;
      }
      arrival = new MutationObserver(() => {
        if (root.inert) return;
        arrival?.disconnect();
        restore();
      });
      arrival.observe(root, { attributes: true, attributeFilter: ['inert'] });
    });
    return () => {
      cancelled = true;
      arrival?.disconnect();
      cancelAnimationFrame(frame);
      textTrackingRef.current = false;
    };
  }, [chapterIndex, chapterCount, getTextRange, enabled, positionReady, textRestoreRef]);

  const restoreLayout = useCallback(() => {
    if (!textTrackingRef.current) return;
    const range = getTextRange();
    if (range.start === trackedRange.current.start && range.length === trackedRange.current.length) return;
    trackedRange.current = range;
    const previousScroll = window.scrollY;
    window.scrollTo({ top: range.start + range.length * textRestoreRef.current.chapterProgress, behavior: 'instant' });
    if (window.scrollY !== previousScroll) layoutScroll.current = window.scrollY;
  }, [getTextRange, textRestoreRef]);

  // The same chapter stays mounted while the shell changes around it.
  useLayoutEffect(restoreLayout, [focusMode, restoreLayout]);
  useEffect(() => {
    if (!textReady || !contentRef.current || !toolbarRef.current) return;
    const observer = new ResizeObserver(restoreLayout);
    observer.observe(contentRef.current);
    observer.observe(toolbarRef.current);
    window.addEventListener('resize', restoreLayout);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', restoreLayout);
    };
  }, [restoreLayout, textReady]);

  useEffect(() => {
    if (!enabled || !textReady || chapterCount === 0) return;
    const handleScroll = () => {
      if (!textTrackingRef.current) return;
      const range = getTextRange();
      if (range.start !== trackedRange.current.start || range.length !== trackedRange.current.length) return;
      const restoredScroll = layoutScroll.current;
      layoutScroll.current = null;
      if (window.scrollY === restoredScroll) return;
      const percent = textScrollProgress(window.scrollY, range);
      textRestoreRef.current = { chapterIndex, chapterProgress: percent };
      setScrollPercent(percent);
      onPosition({ version: 1, format: 'txt', chapterIndex, chapterProgress: percent }, (chapterIndex + percent) / chapterCount);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => { window.removeEventListener('scroll', handleScroll); };
  }, [chapterCount, chapterIndex, getTextRange, enabled, onPosition, textReady, textRestoreRef]);

  const goToChapter = useCallback((idx: number) => {
    if (!positionReady || idx < 0 || idx >= chapterCount || idx === chapterIndex) { return; }
    onFlush();
    textTrackingRef.current = false;
    textRestoreRef.current = { chapterIndex: idx, chapterProgress: 0 };
    setTextReady(false);
    setChapterIndex(idx);
    setScrollPercent(0);
    onPosition({ version: 1, format: 'txt', chapterIndex: idx, chapterProgress: 0 }, idx / chapterCount);
  }, [chapterIndex, chapterCount, onFlush, positionReady, onPosition, textRestoreRef]);

  const prevChapter = () => {
    if (chapterIndex > 0) goToChapter(chapterIndex - 1);
  };

  const nextChapter = () => {
    if (chapterIndex < chapterCount - 1) goToChapter(chapterIndex + 1);
  };

  const totalProgress = chapterCount ? ((chapterIndex + scrollPercent) / chapterCount) * 100 : 0;
  return { chapterIndex, setChapterIndex, scrollPercent, setScrollPercent, contentRef, toolbarRef, textReady, goToChapter, prevChapter, nextChapter, totalProgress };
}
