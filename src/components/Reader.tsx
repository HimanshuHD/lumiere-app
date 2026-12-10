import { Snackbar, useToast } from '@/shared/ui';
import { defaultSettings, readerTypefaces, type Typeface } from '@/domain/reader-preferences';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocationBookmarks, useReadingStatuses } from '@/hooks/useData';
import { ReadingStatusControl } from '@/components/ReadingStatusControl';
import { LibraryMembershipButton } from '@/components/LibraryMembershipButton';
import { DemoBadge } from '@/components/DemoBadge';
import { EllipsisVertical, ChevronLeft, ChevronRight, ChevronDown, Bookmark, SlidersHorizontal, List, X, Type, ALargeSmall, MoveHorizontal, AlignJustify, Maximize, Minimize, BookOpen, Sun, Moon, Coffee } from 'lucide-react';
import type { NavItem } from 'epubjs/types/navigation';
import type { Document } from '@/domain/documents';
import { fontSizeMap, lineHeightMap, themeMap } from '@/features/reader/preferences';
import { PdfViewer } from '@/components/PdfViewer';
import type { PdfContentsEntry } from '@/features/reader/pdf';
import { setAppTheme, useAppTheme } from '@/shared/ui/app-theme';
import { ReaderHeader } from '@/components/ReaderHeader';
import { ReaderContents, type ReaderContentsEntry } from '@/components/ReaderContents';
import { useAuth } from '@/features/auth';
import { DocumentAccessNotice } from '@/components/DocumentAccessNotice';
import { bookmarkLocation, locationKey, locationLabel, type BookmarkLocation, type LocationBookmark } from '@/domain/location-bookmarks';
import { Tooltip } from '@/shared/ui/tooltip';
import { ReaderLoading } from './ReaderLoading';
import { ReaderBookmarkProgress, ReaderProgressRail } from './ReaderBookmarkProgress';
import { RemoveBookmarkDialog } from './RemoveBookmarkDialog';
import { LocationBookmarkList, SaveLocationButton } from './LocationBookmarkList';
import './location-bookmarks.css';
import { useReaderController } from '@/features/reader/session';
// Keep the experimental rail available for a later preview.
const progressRailEnabled = false;

interface ReaderProps {
  document: Document;
  bookmarkId?: string;
  onResume: () => void;
  onBack: () => void;
  backDestination?: string;
  headerTarget: HTMLElement | null;
}
export function Reader(props: ReaderProps) {
  const { user } = useAuth();
  return <ReaderSession key={`${user?.id || 'anonymous'}:${props.document.id}`} {...props} />;
}
function ReaderSession({ document: doc, bookmarkId, onResume, onBack, backDestination = 'library', headerTarget }: ReaderProps) {
  const readerTheme = useAppTheme();
  const [focusMode, setFocusMode] = useState(false);
  const [dismissedSaveNotice, setDismissedSaveNotice] = useState<string | null>(null);
  const [panel, setPanel] = useState<'contents' | 'settings' | 'book' | 'bookmarks' | null>(null);
  const [pdfControls, setPdfControls] = useState<HTMLDivElement | null>(null);
  const [pdfLocation, setPdfLocation] = useState({ page: 0, total: 0 });
  const updatePdfLocation = useCallback((page: number, total: number) => setPdfLocation({ page, total }), []);
  const [pdfContents, setPdfContents] = useState<PdfContentsEntry[]>([]);
  const [requestedPdfPage, setRequestedPdfPage] = useState<{ page: number; bookmark?: boolean } | null>(null);
  const contentsToggle = useRef<HTMLButtonElement>(null);
  const closeContents = useRef<HTMLButtonElement>(null);
  const settingsToggle = useRef<HTMLButtonElement>(null);
  const closeSettings = useRef<HTMLButtonElement>(null);
  const bookToggle = useRef<HTMLButtonElement>(null);
  const closeBook = useRef<HTMLButtonElement>(null);
  const bookmarksToggle = useRef<HTMLButtonElement>(null);
  const closeBookmarks = useRef<HTMLButtonElement>(null);
  const previousPanel = useRef<typeof panel>(null);
  const focusToggle = useRef<HTMLButtonElement>(null);
  const showToc = panel === 'contents';
  const showSettings = panel === 'settings';
  const showBookActions = panel === 'book';
  const showBookmarks = panel === 'bookmarks';
  const { deferProgressSave, settings, setSettings, positionReady, initialPositionRef, initialLegacyProgressRef, onPdfPosition, progressLoading, progressError, retryLoadProgress, getSaveState, retryProgress, locked, fileUrl, fileAccessError, textMode, chapterIndex, contentRef, scrollRef, textReady, prevChapter, nextChapter, totalProgress, goToChapter, chapter, epubMode, setEpubMode, epubFixedLayout, epubReady, epubLoading, epubReflowing, epubError, setEpubLoadAttempt, epubPosition, epubAtStart, epubAtEnd, epubViewerRef, epubPositionWarning, turnEpubChapter, epubContents, epubSection, goToEpubSection, seekEpubProgress, goToEpubBookmark, getEpubBookmarkPercent, epubBookmarkLocation, goToTextBookmark, scrollPercent } = useReaderController(doc);

  const isEpub = doc.file_format === 'epub';
  const bookmarks = useLocationBookmarks(!locked);
  const bookBookmarks = bookmarks.data.filter(bookmark => bookmark.documentId === doc.id);
  const currentLocation = textMode
    ? textReady && chapter ? bookmarkLocation({ version: 1, format: 'txt', chapterIndex, chapterProgress: scrollPercent }) : null
    : isEpub
      ? epubReady && !epubReflowing ? epubBookmarkLocation : null
      : pdfLocation.total ? { format: 'pdf' as const, page: pdfLocation.page } : null;
  const canJumpToBookmark = !!currentLocation;
  const { showToast } = useToast();
  const [failedSaveLocation, setFailedSaveLocation] = useState<BookmarkLocation | null>(null);
  const [savingBookmark, setSavingBookmark] = useState(false);
  const [readerOpened, setReaderOpened] = useState(false);
  const [jumpingBookmark, setJumpingBookmark] = useState(false);
  const [unavailableBookmark, setUnavailableBookmark] = useState(false);
  const [removedUnavailable, setRemovedUnavailable] = useState(false);
  const [confirmUnavailableRemoval, setConfirmUnavailableRemoval] = useState(false);
  const attemptedBookmark = useRef(false);
  const currentKey = currentLocation && locationKey(currentLocation);
  const currentSaved = !!currentKey && bookBookmarks.some(bookmark => locationKey(bookmark.location) === currentKey);

  const jumpToBookmark = useCallback(async ({ location }: LocationBookmark) => {
    if (textMode && location.format === 'txt') return goToTextBookmark(location);
    if (isEpub && location.format === 'epub') return goToEpubBookmark(location.cfi);
    if (doc.file_format === 'pdf' && location.format === 'pdf' && location.page <= pdfLocation.total) {
      setRequestedPdfPage({ page: location.page, bookmark: true });
      return true;
    }
    return false;
  }, [doc.file_format, goToEpubBookmark, goToTextBookmark, isEpub, pdfLocation.total, textMode]);

  const linkedBookmark = bookBookmarks.find(bookmark => bookmark.id === bookmarkId);
  useEffect(() => {
    if (!bookmarkId || locked || attemptedBookmark.current || bookmarks.status !== 'success') return;
    if (!linkedBookmark) {
      attemptedBookmark.current = true;
      setUnavailableBookmark(true);
      return;
    }
    if (!canJumpToBookmark) return;
    attemptedBookmark.current = true;
    setJumpingBookmark(true);
    void jumpToBookmark(linkedBookmark).then(opened => {
      setJumpingBookmark(false);
      if (!opened) setUnavailableBookmark(true);
    });
  }, [bookmarkId, bookmarks.status, canJumpToBookmark, jumpToBookmark, linkedBookmark, locked]);

  const documentReady = textMode ? textReady || doc.chapters.length === 0 : isEpub ? epubReady : pdfLocation.total > 0;
  const awaitingBookmark = !!bookmarkId && !bookmarks.error && !unavailableBookmark
    && (!attemptedBookmark.current || jumpingBookmark
      || (linkedBookmark?.location.format === 'pdf' && linkedBookmark.location.page !== pdfLocation.page));
  const showLoadProgress = !readerOpened && (!documentReady || awaitingBookmark);
  useLayoutEffect(() => {
    if (documentReady && !awaitingBookmark && !readerOpened) setReaderOpened(true);
  }, [awaitingBookmark, documentReady, readerOpened]);

  async function saveCurrentBookmark(location = currentLocation) {
    if (!location || savingBookmark) return;
    setSavingBookmark(true);
    setFailedSaveLocation(null);
    try {
      const result = await bookmarks.save(doc.id, location);
      showToast(result === 'existing' ? 'This location is already saved.' : 'Bookmark saved.');
    } catch {
      setFailedSaveLocation(location);
    } finally {
      setSavingBookmark(false);
    }
  }

  async function openPanelBookmark(bookmark: LocationBookmark) {
    if (!currentLocation || jumpingBookmark) return false;
    setJumpingBookmark(true);
    try {
      const opened = await jumpToBookmark(bookmark);
      if (opened) setPanel(null);
      else showToast('This saved location is unavailable. You can remove it or continue reading.', 'error');
      return opened;
    } finally {
      setJumpingBookmark(false);
    }
  }

  const surfaceTheme = (textMode || doc.file_format === 'epub') && settings.theme === 'sepia' ? 'sepia' : readerTheme;
  const theme = themeMap[readerTheme];
  const surfaceColors = themeMap[surfaceTheme];

  const { change } = useReadingStatuses(false);
  const opened = useRef(false);
  const [openStatusFailed, setOpenStatusFailed] = useState(false);
  const markOpened = useCallback(() => {
    if (bookmarkId || opened.current) return;
    opened.current = true;
    setOpenStatusFailed(false);
    void change(doc.id, 'opened').then(() => retryLoadProgress()).catch(() => {
      opened.current = false;
      setOpenStatusFailed(true);
    });
  }, [bookmarkId, change, doc.id, retryLoadProgress]);
  useEffect(() => {
    if (!locked && positionReady && ((textMode && textReady && !!chapter) || (!textMode && epubReady))) {
      markOpened();
    }
  }, [chapter, epubReady, locked, markOpened, positionReady, textMode, textReady]);

  useEffect(() => {
    const fullscreenChanged = () => setFocusMode(Boolean(window.document.fullscreenElement));
    window.document.addEventListener('fullscreenchange', fullscreenChanged);
    return () => {
      window.document.removeEventListener('fullscreenchange', fullscreenChanged);
      if (window.document.fullscreenElement === window.document.documentElement) {
        void window.document.exitFullscreen().catch(() => {});
      }
    };
  }, []);

  async function toggleFullscreen() {
    if (focusMode) {
      if (window.document.fullscreenElement) {
        await window.document.exitFullscreen().catch(() => {});
      } else {
        setFocusMode(false);
      }
      return;
    }
    setPanel(null);
    if (window.document.fullscreenEnabled) {
      try {
        await window.document.documentElement.requestFullscreen();
        return;
      } catch { /* Keep an in-app fullscreen layout when the browser declines. */ }
    }
    setFocusMode(true);
  }

  useLayoutEffect(() => {
    if (panel === 'contents') closeContents.current?.focus({ preventScroll: true });
    if (panel === 'settings') closeSettings.current?.focus({ preventScroll: true });
    if (panel === 'book') closeBook.current?.focus({ preventScroll: true });
    if (panel === 'bookmarks') closeBookmarks.current?.focus({ preventScroll: true });
    if (!panel && previousPanel.current === 'contents') contentsToggle.current?.focus({ preventScroll: true });
    if (!panel && previousPanel.current === 'book') bookToggle.current?.focus({ preventScroll: true });
    if (!panel && previousPanel.current === 'bookmarks') bookmarksToggle.current?.focus({ preventScroll: true });
    if (!panel && previousPanel.current === 'settings') settingsToggle.current?.focus({ preventScroll: true });
    previousPanel.current = panel;
  }, [panel]);

  useEffect(() => {
    function onEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || window.document.querySelector('dialog[open]')) return;
      if (panel) setPanel(null);
      else if (focusMode) {
        if (window.document.fullscreenElement) void window.document.exitFullscreen().catch(() => {});
        else setFocusMode(false);
        focusToggle.current?.focus({ preventScroll: true });
      }
    }
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [focusMode, panel]);

  useEffect(() => {
    if (!showSettings) return;
    function dismissOutside(event: PointerEvent) {
      const target = event.target as Element | null;
      if (!target?.closest('#reader-settings, [data-reader-settings-toggle]')) setPanel(null);
    }
    // A pointer inside the EPUB changes window focus because the book is in an iframe.
    let frame = 0;
    function dismissAfterFrameFocus() {
      frame = requestAnimationFrame(() => {
        if (epubViewerRef.current?.contains(window.document.activeElement)) setPanel(null);
      });
    }
    window.document.addEventListener('pointerdown', dismissOutside, true);
    window.addEventListener('blur', dismissAfterFrameFocus);
    return () => {
      window.document.removeEventListener('pointerdown', dismissOutside, true);
      window.removeEventListener('blur', dismissAfterFrameFocus);
      cancelAnimationFrame(frame);
    };
  }, [showSettings, epubViewerRef]);

  if (locked || !positionReady) {
    return (
      <div className={`reader-workspace ${theme.bg}`}>
        <ReaderHeader target={headerTarget} theme={readerTheme} title={doc.title} author={doc.author} onBack={onBack} backDestination={backDestination} />
        {!locked && !progressError ? <ReaderLoading format={textMode ? 'txt' : isEpub ? 'epub' : 'pdf'} />
          : <div className={`reader-notice ${theme.text}`} role="status">
            {locked ? <DocumentAccessNotice /> : <>
              <p>Could not load your reading position.</p>
              <button className="mt-4 underline" onClick={() => void retryLoadProgress()}>Retry loading position</button>
            </>}
          </div>}
      </div>
    );
  }

  const saveState = getSaveState(doc.id);
  const pending = !!saveState?.pending;
  const conflict = saveState?.status === 'conflict';
  const saveFailed = saveState?.status === 'error';
  const storageFailed = !!saveState?.storageError && pending;
  const positionStatus = conflict ? 'Position conflict' : saveFailed ? 'Could not sync'
    : saveState?.status === 'saving' ? 'Saving position…'
    : pending ? (storageFailed ? 'Position not saved' : 'Waiting to sync')
    : saveState?.row ? 'Position saved' : 'Reading position ready';
  const saveNotice = [
    conflict ? 'A newer position is saved elsewhere.'
      : saveFailed ? (storageFailed ? 'Could not sync your position.' : 'Could not sync. Saved on this device.')
      : null,
    storageFailed ? 'Local save failed. Keep this page open.' : null,
  ].filter(Boolean).join(' ');
  const saveNoticeKey = `${saveState?.pending?.mutationId ?? ''}:${saveNotice}`;
  const saveNoticeDismissed = dismissedSaveNotice === saveNoticeKey;
  const showSaveNotice = !!saveNotice && !saveNoticeDismissed;
  const showBookmarkLoadError = !!bookmarks.error && (showBookmarks || (!!bookmarkId && documentReady));
  const showUnavailableBookmark = !!bookmarkId && documentReady && unavailableBookmark && !removedUnavailable && !bookmarks.error;
  const statusDetail = saveNotice || (currentLocation ? locationLabel(currentLocation) : undefined);

  const showPageControls = (textMode && !!chapter) || isEpub;
  const chapterLabel = textMode ? `${chapterIndex + 1} / ${doc.chapters.length}`
    : !epubReady ? 'Loading chapter…'
    : epubPosition.chapter ? `Chapter ${epubPosition.chapter} of ${epubPosition.total}` : 'Supplementary section';

  const progress = textMode ? totalProgress : isEpub ? epubPosition.progress * 100
    : pdfLocation.total ? pdfLocation.page / pdfLocation.total * 100 : 0;

  function seekReadingProgress(percent: number) {
    const ratio = percent / 100;
    if (textMode) {
      const position = ratio * doc.chapters.length;
      const index = Math.min(doc.chapters.length - 1, Math.floor(position));
      if (index >= 0) goToTextBookmark({ chapterIndex: index, chapterProgress: position - index }, true);
    } else if (isEpub) {
      void seekEpubProgress(ratio);
    } else if (pdfLocation.total) {
      setRequestedPdfPage({ page: Math.max(1, Math.round(ratio * pdfLocation.total)) });
    }
  }

  const progressMarkers = bookBookmarks.flatMap(bookmark => {
    const { location } = bookmark;
    let percent: number | null = null;
    if (location.format === 'txt' && textMode && location.chapterIndex < doc.chapters.length) {
      percent = (location.chapterIndex + location.chapterProgress) / doc.chapters.length * 100;
    } else if (location.format === 'pdf' && location.page <= pdfLocation.total) {
      percent = location.page / pdfLocation.total * 100;
    } else if (location.format === 'epub' && isEpub && epubReady) {
      percent = getEpubBookmarkPercent(location.cfi, location.chapter?.progress);
    }
    return percent === null ? [] : [{ bookmark, percent, isCurrent: locationKey(location) === currentKey }];
  }).sort((a, b) => a.percent - b.percent);

  function normalizeEpub(entries: NavItem[]): ReaderContentsEntry[] {
    return entries.map(entry => ({ title: entry.label.trim(), target: entry.href || null,
      children: entry.subitems && normalizeEpub(entry.subitems) }));
  }
  function normalizePdf(entries: PdfContentsEntry[]): ReaderContentsEntry[] {
    return entries.map(entry => ({ title: entry.title, target: entry.page, page: entry.page ?? undefined,
      children: normalizePdf(entry.children) }));
  }
  const entries = textMode
    ? doc.chapters.map((entry, index) => ({ title: entry.title, target: index, page: index + 1 }))
    : isEpub ? normalizeEpub(epubContents) : normalizePdf(pdfContents);

  function contentsScore(entry: ReaderContentsEntry) {
    if (textMode) return entry.target === chapterIndex ? 1 : 0;
    if (isEpub) {
      if (!epubSection || typeof entry.target !== 'string') return 0;
      if (entry.target === epubSection) return 2;
      return entry.target.split('#')[0] === epubSection.split('#')[0] ? 1 : 0;
    }
    return typeof entry.target === 'number' && entry.target <= pdfLocation.page ? entry.target : 0;
  }

  function navigateFromContents(target: string | number) {
    if (typeof target === 'string') void goToEpubSection(target);
    else if (textMode) goToChapter(target);
    else setRequestedPdfPage({ page: target });
    if (window.innerWidth < 768) setPanel(null);
  }

  const themeControls = (
    <>
      <button type="button" className="reader-fit-button"
        aria-label={readerTheme === 'dark' ? 'Switch to light reader theme' : 'Switch to dark reader theme'}
        onClick={() => {
          const nextTheme = readerTheme === 'dark' ? 'light' : 'dark';
          setAppTheme(nextTheme);
          setSettings(previous => ({ ...previous, theme: nextTheme }));
        }}>
        {readerTheme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
        <Tooltip label={readerTheme === 'dark' ? 'Light mode' : 'Dark mode'} />
      </button>
      <button type="button" className="reader-fit-button" aria-label="Sepia"
        aria-pressed={surfaceTheme === 'sepia'}
        onClick={() => setSettings(previous => ({ ...previous, theme: surfaceTheme === 'sepia' ? readerTheme : 'sepia' }))}>
        <Coffee aria-hidden="true" />
        <Tooltip label="Sepia" />
      </button>
    </>
  );

  const showProgressRail = progressRailEnabled && !showLoadProgress && (textMode ? !!chapter : isEpub ? epubReady : pdfLocation.total > 0);

  return (
    <div className={`reader-workspace ${theme.bg}`} data-reader-theme={readerTheme} data-focus-mode={focusMode}>
      <ReaderHeader target={headerTarget} theme={readerTheme} title={doc.title} author={doc.author} onBack={onBack} backDestination={backDestination} hideControls={showLoadProgress} positionStatus={documentReady && !showLoadProgress ? positionStatus : undefined} positionDetail={statusDetail}
        onShowPositionDetail={saveNotice && saveNoticeDismissed ? () => setDismissedSaveNotice(null) : undefined}>
        {showPageControls && (
          <div className="reader-page-controls" role="group" aria-label="Reading navigation">
            {textMode && (
              <button type="button" className="reader-icon-button" aria-label="Previous chapter"
                disabled={chapterIndex === 0} onClick={prevChapter}>
                <ChevronLeft aria-hidden="true" className="h-4 w-4" />
              </button>
            )}
            <span className={isEpub ? "reader-chapter-detail" : "reader-page-number"} title={textMode ? 'Chapter' : undefined} data-epub-chapter={isEpub ? '' : undefined}>
              {isEpub && <BookOpen aria-hidden="true" />}
              {chapterLabel}
            </span>
            {textMode && (
              <button type="button" className="reader-icon-button" aria-label="Next chapter"
                disabled={chapterIndex === doc.chapters.length - 1} onClick={nextChapter}>
                <ChevronRight aria-hidden="true" className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
        {doc.file_format === 'pdf' && <div className="reader-pdf-controls" ref={setPdfControls} />}
        <div className="reader-header-actions">
          <button type="button" ref={focusToggle} onClick={() => void toggleFullscreen()}
            aria-label={focusMode ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={focusMode ? 'Exit fullscreen' : 'Enter fullscreen'} className="reader-icon-button">
            {focusMode ? <Minimize aria-hidden="true" className="h-4 w-4" /> : <Maximize aria-hidden="true" className="h-4 w-4" />}
          </button>
          {!focusMode && (
            <>
              {(textMode || isEpub) && (
                <button ref={settingsToggle} type="button" onClick={() => setPanel(showSettings ? null : 'settings')}
                  aria-label="Reader settings" title="Reader settings" aria-controls="reader-settings"
                  aria-expanded={showSettings} data-reader-settings-toggle className="reader-icon-button">
                  <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
                </button>
              )}
              <button type="button" ref={bookmarksToggle} onClick={() => setPanel(showBookmarks ? null : 'bookmarks')}
                aria-label="Bookmarks" title="Bookmarks" aria-controls="reader-bookmarks"
                aria-expanded={showBookmarks} className="reader-icon-button">
                <Bookmark aria-hidden="true" className="h-4 w-4" />
              </button>
              <button type="button" ref={bookToggle} onClick={() => setPanel(showBookActions ? null : 'book')} aria-controls="reader-book-actions" aria-label="Book actions" title="Book actions"
                aria-expanded={showBookActions} className="reader-icon-button">
                <EllipsisVertical aria-hidden="true" className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </ReaderHeader>

      {(showSaveNotice || failedSaveLocation || showBookmarkLoadError || showUnavailableBookmark) && <div className="reader-save-snackbar">
        {showSaveNotice && <Snackbar message={saveNotice} type="error" compact onDismiss={() => setDismissedSaveNotice(saveNoticeKey)} action={saveFailed || conflict ? {
          label: conflict ? 'Use this device’s position' : 'Retry saving position',
          onClick: () => void retryProgress(doc.id),
        } : undefined} />}
        {failedSaveLocation && <Snackbar message="Could not save bookmark." type="error" compact
          onDismiss={() => setFailedSaveLocation(null)}
          action={{ label: 'Retry saving bookmark', onClick: () => void saveCurrentBookmark(failedSaveLocation) }} />}
        {showBookmarkLoadError &&
          <Snackbar message={bookmarkId ? 'Could not load this bookmark.' : 'Could not load bookmarks.'} type="error" compact
            action={{ label: 'Retry loading bookmarks', onClick: () => void bookmarks.refetch() }} />}
        {showUnavailableBookmark &&
          <Snackbar message="This bookmark is unavailable." type="error" compact />}
      </div>}
      {openStatusFailed && <div className={`reader-feedback ${theme.text}`}>
        <button className="underline" onClick={markOpened}>Retry recording that this book was opened</button>
      </div>}
      {bookmarkId && documentReady && (unavailableBookmark || bookmarks.error) && (
        <div className="reader-feedback">
          {unavailableBookmark && linkedBookmark && <button className="underline" onClick={() => setConfirmUnavailableRemoval(true)}>
            Remove unavailable bookmark
          </button>}
          {confirmUnavailableRemoval && linkedBookmark && <RemoveBookmarkDialog bookmark={linkedBookmark} onRemove={bookmarks.remove}
            onClose={() => setConfirmUnavailableRemoval(false)}
            onRemoved={() => { setConfirmUnavailableRemoval(false); setRemovedUnavailable(true); }} />}
          {(unavailableBookmark || bookmarks.error) && <button className="underline" onClick={onResume}>Resume reading</button>}
        </div>
      )}
      {!showLoadProgress && <ReaderBookmarkProgress progress={progress} markers={progressMarkers} saved={currentSaved} saving={savingBookmark}
        ready={!!currentLocation && !jumpingBookmark} onSave={() => void saveCurrentBookmark()}
        onJump={openPanelBookmark} />}

      <div className="reader-stage" onScrollCapture={event => {
        if (event.target instanceof Element && event.target.matches('.reader-pdf-scrollport, .reader-scrollport, .epub-container')) {
          deferProgressSave(doc.id);
        }
      }} data-sidebar={showToc ? 'left' : (showBookActions || showBookmarks) ? 'right' : undefined}
        data-progress-rail={showProgressRail || undefined} data-pdf={doc.file_format === 'pdf'} data-reader-loading={showLoadProgress || undefined}>
        {documentReady && showLoadProgress && awaitingBookmark &&
          <ReaderLoading format={textMode ? 'txt' : isEpub ? 'epub' : 'pdf'} overlay />}
        {(textMode || isEpub) && showSettings && (
          <section id="reader-settings" role="dialog" aria-labelledby="reader-settings-title"
            className={`reader-settings-panel ${theme.cardBg} border ${theme.border} rounded-xl`}>
            <header className="reader-settings-heading">
              <h2 id="reader-settings-title" className={`font-semibold ${theme.text}`}>Reader settings</h2>
              <div className="reader-settings-actions">
                <button type="button" className="reader-settings-reset" aria-label="Reset reader settings"
                  onClick={() => setSettings({ ...defaultSettings, theme: readerTheme })}>Reset</button>
                <button ref={closeSettings} type="button" aria-label="Close reader settings" onClick={() => setPanel(null)}
                  className="reader-icon-button"><X aria-hidden="true" className="h-4 w-4" /></button>
              </div>
            </header>
            <div className="reader-settings-fields">
              <div className="reader-setting-select">
                <label className="reader-setting-label" htmlFor="reader-setting-typeface">
                  <Type aria-hidden="true" /> Typeface
                </label>
                <div className="reader-typeface-control">
                  <select id="reader-setting-typeface" value={settings.typeface}
                    onChange={(event) => setSettings({ ...settings, typeface: event.target.value as Typeface })}>
                    {Object.entries(readerTypefaces).map(([value, { label }]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                  <ChevronDown aria-hidden="true" />
                </div>
              </div>
              {([
                { key: 'fontSize', label: 'Font size', Icon: ALargeSmall, options: [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']] },
                { key: 'readingWidth', label: 'Reading width', Icon: MoveHorizontal, options: [['narrow', 'Narrow'], ['wide', 'Wide'], ['full', 'Full width']] },
                { key: 'lineSpacing', label: 'Line spacing', Icon: AlignJustify, options: [['compact', 'Compact'], ['comfortable', 'Comfortable'], ['spacious', 'Spacious']] },
              ] as const).map(({ key, label, Icon, options }) => (
                <fieldset className="reader-setting-group" key={key}>
                  <legend className="reader-setting-label"><Icon aria-hidden="true" /> {label}</legend>
                  <div className="reader-setting-options">
                    {options.map(([value, text]) => (
                      <button type="button" key={value} aria-pressed={settings[key] === value}
                        onClick={() => setSettings(previous => ({ ...previous, [key]: value }))}>
                        {value === defaultSettings[key] ? `${text} (default)` : text}
                      </button>
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
          </section>
        )}

        <button type="button" ref={contentsToggle} hidden={showToc} onClick={() => setPanel('contents')}
          className="reader-contents-toggle reader-icon-button" aria-label="Open contents" aria-expanded={showToc}
          aria-controls="reader-contents">
          <List aria-hidden="true" className="h-4 w-4" /> <span>Contents</span>
        </button>
        <aside id="reader-contents" className={`reader-sidebar reader-contents-panel ${theme.sidebarBg} ${theme.text}`}
          aria-label="Contents" aria-hidden={!showToc} data-open={showToc}
          ref={element => { if (element) element.inert = !showToc; }}>
          <div className="reader-contents-heading">
            <h2 className="font-serif text-lg font-bold">Contents</h2>
            <button ref={closeContents} type="button" aria-label="Close contents" onClick={() => setPanel(null)}
              className="reader-icon-button"><X aria-hidden="true" className="h-4 w-4" /></button>
          </div>
          <ReaderContents entries={entries} score={contentsScore} onNavigate={navigateFromContents} open={showToc} />
        </aside>
        <aside id="reader-bookmarks" className={`reader-sidebar reader-book-panel reader-bookmarks-panel ${theme.sidebarBg} ${theme.text}`}
          aria-labelledby="reader-bookmarks-title" aria-hidden={!showBookmarks} data-open={showBookmarks}
          ref={element => { if (element) element.inert = !showBookmarks; }}>
          <div className="reader-contents-heading">
            <h2 id="reader-bookmarks-title" className="font-serif text-lg font-bold">Bookmarks</h2>
            <button ref={closeBookmarks} type="button" aria-label="Close bookmarks" onClick={() => setPanel(null)}
              className="reader-icon-button"><X aria-hidden="true" className="h-4 w-4" /></button>
          </div>
          {showBookmarks && <>
            <div className="reader-bookmarks-save">
              <SaveLocationButton label={currentLocation ? locationLabel(currentLocation) : 'Open a reading location first'}
                saved={currentSaved} saving={savingBookmark}
                disabled={!currentLocation || jumpingBookmark || bookmarks.loading || !!bookmarks.error}
                onSave={() => void saveCurrentBookmark()} />
            </div>
            <section className="reader-bookmarks-saved" aria-labelledby="reader-saved-locations">
              <h3 id="reader-saved-locations" className="reader-bookmarks-list-heading">Saved locations</h3>
              {bookmarks.loading && <p className="text-sm" role="status">Loading bookmarks…</p>}
              {!bookmarks.loading && !bookmarks.error && bookBookmarks.length === 0 &&
                <p className="text-sm">No bookmarks in this book yet.</p>}
              <LocationBookmarkList bookmarks={bookBookmarks} onJump={bookmark => void openPanelBookmark(bookmark)}
                onRemove={bookmarks.remove} disabled={!currentLocation || jumpingBookmark} />
            </section>
          </>}
        </aside>
        <aside id="reader-book-actions" className={`reader-sidebar reader-book-panel ${theme.sidebarBg} ${theme.text}`}
          aria-label="Book actions" aria-hidden={!showBookActions} data-open={showBookActions}
          ref={element => { if (element) element.inert = !showBookActions; }}>
          <div className="reader-contents-heading">
            <h2 className="font-serif text-lg font-bold">Book actions</h2>
            <button ref={closeBook} type="button" aria-label="Close book actions" onClick={() => setPanel(null)}
              className="reader-icon-button"><X aria-hidden="true" className="h-4 w-4" /></button>
          </div>
          {showBookActions && <div className="mt-3 flex flex-wrap items-center gap-3">
            <ReadingStatusControl book={doc} />
            <LibraryMembershipButton document={doc} />
            <DemoBadge document={doc} />
          </div>}
        </aside>

        {/* PDF Reader (pdfjs-dist canvas) */}
        {!textMode && doc.file_format === 'pdf' && !progressLoading && (
          <div className="reader-surface">
            {fileUrl ? (
              <PdfViewer
                key={doc.id}
                url={fileUrl}
                title={doc.title}
                initialProgress={initialLegacyProgressRef.current}
                initialPosition={initialPositionRef.current}
                onPositionChange={onPdfPosition}
                onOpened={markOpened}
                controlsTarget={pdfControls}
                requestedPage={requestedPdfPage}
                onContentsChange={setPdfContents}
                onPageChange={updatePdfLocation}
                dark={readerTheme === 'dark'}
                onToggleTheme={() => setAppTheme(readerTheme === 'dark' ? 'light' : 'dark')}
              />
            ) : fileAccessError || (!doc.file_storage_path && !doc.file_url) ? (
              <p className="py-12 text-center text-sm text-stone-500">{fileAccessError
                || 'The original document file is unavailable. Contact an administrator for help.'}</p>
            ) : <ReaderLoading format="pdf" overlay />}
          </div>
        )}

        {/* EPUB Reader (epub.js) */}
        {!textMode && doc.file_format === 'epub' && (
          <div className="reader-surface reader-epub-stage" data-reading-surface={surfaceTheme} data-epub-mode={epubMode} data-epub-fixed={epubFixedLayout}>
            {epubPositionWarning && <p role="status" className="reader-epub-warning">{epubPositionWarning}</p>}
            {fileUrl && <div ref={epubViewerRef} className="reader-epub-view" data-reading-width={settings.readingWidth}
              data-loading={!epubReady || epubReflowing} tabIndex={0} role="region" aria-label="EPUB reading area"
              aria-busy={!epubReady || epubReflowing} />}
            {fileUrl && (
              <>
                <button type="button" className="reader-fit-button reader-epub-turn reader-epub-turn-previous"
                  aria-label="Previous EPUB chapter" title="Previous EPUB chapter" disabled={!epubReady || epubReflowing || epubAtStart}
                  onClick={() => void turnEpubChapter('previous')}>
                  <ChevronLeft aria-hidden="true" />
                </button>
                <button type="button" className="reader-fit-button reader-epub-turn reader-epub-turn-next"
                  aria-label="Next EPUB chapter" title="Next EPUB chapter" disabled={!epubReady || epubReflowing || epubAtEnd}
                  onClick={() => void turnEpubChapter('next')}>
                  <ChevronRight aria-hidden="true" />
                </button>
              </>
            )}
            <div className="reader-fit-rail" role="group" aria-label="EPUB view controls">
              <button type="button" className="reader-fit-button" aria-label="Two-page view"
                aria-pressed={epubMode === 'spread'} disabled={!epubReady || epubFixedLayout}
                onClick={() => setEpubMode(epubMode === 'spread' ? 'single' : 'spread')}>
                <BookOpen aria-hidden="true" />
                <Tooltip label="Two-page view" />
              </button>
              {themeControls}
            </div>
            {!fileUrl && (fileAccessError || (!doc.file_storage_path && !doc.file_url) ? (
              <p className="py-12 text-center text-sm text-stone-500">{fileAccessError
                || 'The original document file is unavailable. Contact an administrator for help.'}</p>
            ) : <ReaderLoading format="epub" overlay />)}
            {fileUrl && !epubError && (epubLoading || !epubReady || epubReflowing) && (
              !readerOpened ? <ReaderLoading format="epub" overlay />
              : <div className="reader-epub-loading absolute inset-0 flex flex-col items-center justify-center gap-3" role="status">
                <div className="h-8 w-8 rounded-full border-2 border-amber-600 border-t-transparent motion-safe:animate-spin" aria-hidden="true" />
                <p className="text-sm">{epubReflowing ? 'Adjusting EPUB layout…' : 'Loading EPUB…'}</p>
              </div>
            )}
            {epubError && (
              <div className="absolute inset-0 flex items-center justify-center bg-white px-6">
                <div className="max-w-md text-center">
                  <p className="mb-2 text-sm font-medium text-red-600">Could not open this EPUB</p>
                  <p className="mb-4 text-xs text-stone-500">{epubError}</p>
                  <button
                    onClick={() => setEpubLoadAttempt((attempt) => attempt + 1)}
                    className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-amber-800"
                  >
                    Try again
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {textMode && (
          <div className="reader-fit-rail reader-text-rail" role="group" aria-label="TXT view controls">
            {themeControls}
          </div>
        )}

        {textMode && (
          <div ref={scrollRef} className="reader-surface reader-scrollport" data-reading-surface={surfaceTheme} tabIndex={0} role="region" aria-label="Reading area">
            {chapter && !textReady && (!readerOpened ? <ReaderLoading format="txt" overlay />
              : <p role="status" className="reader-text-loading">Restoring your reading position…</p>)}
            {!chapter && <p className="reader-notice" role="status">This document has no readable chapters.</p>}
            {chapter && (
              <div ref={contentRef} style={{ visibility: textReady ? 'visible' : 'hidden' }} className="reader-text-content">
                <article className="reader-prose" data-reading-width={settings.readingWidth} data-typeface={settings.typeface}
                  style={{ fontFamily: readerTypefaces[settings.typeface].family || undefined }}>
                  <div className="reader-chapter-heading">
                    <p className={`mb-2 text-xs font-medium uppercase tracking-widest ${surfaceColors.subText}`}>
                      Chapter {chapterIndex + 1} of {doc.chapters.length}
                    </p>
                    <h1 className={`font-serif text-3xl font-bold italic tracking-tight sm:text-4xl ${surfaceColors.text}`}>
                      {chapter.title}
                    </h1>
                  </div>
                  <div className={`${surfaceColors.text} ${fontSizeMap[settings.fontSize]} ${lineHeightMap[settings.lineSpacing]}`}>
                    {chapter.content.split('\n\n').map((paragraph, index) => (
                      <p key={index} data-reading-paragraph className="mb-6 whitespace-pre-line">{paragraph}</p>
                    ))}
                  </div>
                  {chapterIndex === doc.chapters.length - 1 && (
                    <p className={`mt-12 text-center text-sm italic ${surfaceColors.subText}`}>The End</p>
                  )}
                </article>
              </div>
            )}
          </div>
        )}
        {showProgressRail && <ReaderProgressRail progress={progress} markers={progressMarkers}
          ready={!!currentLocation && !jumpingBookmark} onSeek={seekReadingProgress} onJump={openPanelBookmark} />}
      </div>
    </div>
  );
}
