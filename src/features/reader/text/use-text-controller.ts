import { useState, useRef, useEffect, useLayoutEffect, useCallback, type MutableRefObject } from 'react';
import type { ReaderPosition } from '@/domain/reading-position';
import { textScrollRange, textScrollProgress } from './scroll';
export function useTextController(chapterCount: number, enabled: boolean, positionReady: boolean, textRestoreRef: MutableRefObject<{chapterIndex: number; chapterProgress: number}>,
  onPosition: (position: Extract<ReaderPosition, {format: 'txt'}>, progress: number) => void, onFlush: () => void) {
  const [chapterIndex, setChapterIndex] = useState(0);
  const [scrollPercent, setScrollPercent] = useState(0);
  const [bookmarkRestore, setBookmarkRestore] = useState(0);
  const [textReady, setTextReady] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textTrackingRef = useRef(false);
  const saveRestoredPosition = useRef(false);
  const trackedRange = useRef({ start: 0, length: 0 });
  const paragraphAnchor = useRef<{ paragraph: HTMLElement; fraction: number } | null>(null);
  const layoutScroll = useRef<number | null>(null);
  const getTextRange = useCallback(() => {
    const el = contentRef.current;
    const scrollport = scrollRef.current;
    if (!el || !scrollport) return { start: 0, length: 0 };
    const contentTop = el.getBoundingClientRect().top - scrollport.getBoundingClientRect().top + scrollport.scrollTop;
    return textScrollRange(contentTop, el.scrollHeight, scrollport.clientHeight, scrollport.scrollHeight, 0);
  }, []);

  const captureParagraph = useCallback((scrollport: HTMLElement) => {
    const top = scrollport.getBoundingClientRect().top;
    const paragraphs = contentRef.current?.querySelectorAll<HTMLElement>('[data-reading-paragraph]');
    if (!paragraphs || !paragraphs.length) return;
    let first = 0;
    let end = paragraphs.length;
    while (first < end) {
      const middle = Math.floor((first + end) / 2);
      if (paragraphs[middle].getBoundingClientRect().bottom <= top) first = middle + 1;
      else end = middle;
    }
    const paragraph = paragraphs[first];
    const rect = paragraph?.getBoundingClientRect();
    paragraphAnchor.current = rect && rect.height > 0 && rect.top <= top
      ? { paragraph, fraction: (top - rect.top) / rect.height }
      : null;
  }, []);

  // Layout must exist before restoring; suppress scroll-generated saves until finished.
  useLayoutEffect(() => {
    if (!enabled || !positionReady || chapterCount === 0) return;
    let cancelled = false;
    let frame = 0;
    const scrollport = scrollRef.current;
    if (!scrollport) return;
    textTrackingRef.current = false;
    layoutScroll.current = null;
    paragraphAnchor.current = null;
    setTextReady(false);
    const restore = () => {
      frame = requestAnimationFrame(() => {
        const range = getTextRange();
        trackedRange.current = range;
        scrollport.scrollTo({ top: range.start + range.length * textRestoreRef.current.chapterProgress, behavior: 'instant' });
        layoutScroll.current = scrollport.scrollTop;
        const fraction = textScrollProgress(scrollport.scrollTop, range);
        textRestoreRef.current = { chapterIndex, chapterProgress: fraction };
        setScrollPercent(fraction);
        frame = requestAnimationFrame(() => {
          if (cancelled) return;
          captureParagraph(scrollport);
          textTrackingRef.current = true;
          setTextReady(true);
          if (saveRestoredPosition.current) {
            saveRestoredPosition.current = false;
            onPosition({ version: 1, format: 'txt', chapterIndex, chapterProgress: fraction }, (chapterIndex + fraction) / chapterCount);
          }
        });
      });
    };
    void window.document.fonts.ready.then(() => {
      if (!cancelled) restore();
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      textTrackingRef.current = false;
    };
  }, [bookmarkRestore, chapterIndex, chapterCount, getTextRange, enabled, positionReady, textRestoreRef, captureParagraph, onPosition]);

  const restoreLayout = useCallback(() => {
    const scrollport = scrollRef.current;
    if (!scrollport || !textTrackingRef.current) return;
    const range = getTextRange();
    if (range.start === trackedRange.current.start && range.length === trackedRange.current.length) return;
    trackedRange.current = range;
    const previousScroll = scrollport.scrollTop;
    const anchor = paragraphAnchor.current;
    const rect = anchor && contentRef.current?.contains(anchor.paragraph) ? anchor.paragraph.getBoundingClientRect() : null;
    const target = rect && anchor
      ? previousScroll + rect.top - scrollport.getBoundingClientRect().top + rect.height * anchor.fraction
      : range.start + range.length * textRestoreRef.current.chapterProgress;
    scrollport.scrollTo({ top: target, behavior: 'instant' });
    if (scrollport.scrollTop !== previousScroll) layoutScroll.current = scrollport.scrollTop;
  }, [getTextRange, textRestoreRef]);

  useLayoutEffect(() => {
    if (!textReady || !contentRef.current || !scrollRef.current) return;
    const observer = new ResizeObserver(restoreLayout);
    observer.observe(contentRef.current);
    observer.observe(scrollRef.current);
    restoreLayout();
    return () => observer.disconnect();
  }, [restoreLayout, textReady]);

  useEffect(() => {
    const scrollport = scrollRef.current;
    if (!enabled || !scrollport || !textReady || chapterCount === 0) return;
    const handleScroll = () => {
      if (!textTrackingRef.current) return;
      const range = getTextRange();
      if (range.start !== trackedRange.current.start || range.length !== trackedRange.current.length) return;
      const restoredScroll = layoutScroll.current;
      layoutScroll.current = null;
      if (scrollport.scrollTop === restoredScroll) return;
      captureParagraph(scrollport);
      const percent = textScrollProgress(scrollport.scrollTop, range);
      textRestoreRef.current = { chapterIndex, chapterProgress: percent };
      setScrollPercent(percent);
      onPosition({ version: 1, format: 'txt', chapterIndex, chapterProgress: percent }, (chapterIndex + percent) / chapterCount);
    };
    scrollport.addEventListener('scroll', handleScroll, { passive: true });
    return () => { scrollport.removeEventListener('scroll', handleScroll); };
  }, [chapterCount, chapterIndex, getTextRange, enabled, onPosition, textReady, textRestoreRef, captureParagraph]);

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

  const goToTextBookmark = useCallback((location: { chapterIndex: number; chapterProgress: number }, savePosition = false) => {
    if (!textReady || location.chapterIndex >= chapterCount) return false;
    textTrackingRef.current = false;
    saveRestoredPosition.current = savePosition;
    textRestoreRef.current = location;
    setChapterIndex(location.chapterIndex);
    setBookmarkRestore(value => value + 1);
    setTextReady(false);
    return true;
  }, [chapterCount, textReady, textRestoreRef]);

  const prevChapter = () => {
    if (chapterIndex > 0) goToChapter(chapterIndex - 1);
  };

  const nextChapter = () => {
    if (chapterIndex < chapterCount - 1) goToChapter(chapterIndex + 1);
  };

  const totalProgress = chapterCount ? ((chapterIndex + scrollPercent) / chapterCount) * 100 : 0;
  return { chapterIndex, setChapterIndex, scrollPercent, setScrollPercent, contentRef, scrollRef, textReady, goToTextBookmark, goToChapter, prevChapter, nextChapter, totalProgress };
}
