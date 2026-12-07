import { readerTypefaces, type ReadingWidth, type Typeface } from '@/domain/reader-preferences';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useReadingStatuses } from '@/hooks/useData';
import { ReadingStatusControl } from '@/components/ReadingStatusControl';
import { Modal } from '@/shared/ui';
import { LibraryMembershipButton } from '@/components/LibraryMembershipButton';
import { DemoBadge } from '@/components/DemoBadge';
import { EllipsisVertical, ChevronLeft, ChevronRight, Bookmark, BookmarkCheck, Settings, List, X, Type, Maximize, Minimize, BookOpen, MoveVertical, Sun, Moon, Coffee } from 'lucide-react';
import type { NavItem } from 'epubjs/types/navigation';
import type { Document } from '@/domain/documents';
import { type FontSize, type LineSpacing, fontSizeMap, lineHeightMap, themeMap } from '@/features/reader/preferences';
import { PdfViewer } from '@/components/PdfViewer';
import type { PdfContentsEntry } from '@/features/reader/pdf';
import { setAppTheme, useAppTheme } from '@/shared/ui/app-theme';
import { ReaderHeader } from '@/components/ReaderHeader';
import { ReaderContents, type ReaderContentsEntry } from '@/components/ReaderContents';
import { useAuth } from '@/features/auth';
import { DocumentAccessNotice } from '@/components/DocumentAccessNotice';
import { useReaderController } from '@/features/reader/session';
interface ReaderProps { document: Document; onBack: () => void; backDestination?: string; headerTarget: HTMLElement | null }
export function Reader(props: ReaderProps) {
  const { user } = useAuth();
  return <ReaderSession key={`${user?.id || 'anonymous'}:${props.document.id}`} {...props} />;
}
function ReaderSession({ document: doc, onBack, backDestination = 'library', headerTarget }: ReaderProps) {
  const readerTheme = useAppTheme();
  const [focusMode, setFocusMode] = useState(false);
  const [panel, setPanel] = useState<'contents' | 'settings' | 'book' | null>(null);
  const [pdfControls, setPdfControls] = useState<HTMLDivElement | null>(null);
  const [pdfLocation, setPdfLocation] = useState({ page: 0, total: 0 });
  const updatePdfLocation = useCallback((page: number, total: number) => setPdfLocation({ page, total }), []);
  const [pdfContents, setPdfContents] = useState<PdfContentsEntry[]>([]);
  const [requestedPdfPage, setRequestedPdfPage] = useState<{ page: number } | null>(null);
  const contentsToggle = useRef<HTMLButtonElement>(null);
  const closeContents = useRef<HTMLButtonElement>(null);
  const bookToggle = useRef<HTMLButtonElement>(null);
  const closeBook = useRef<HTMLButtonElement>(null);
  const previousPanel = useRef<typeof panel>(null);
  const focusToggle = useRef<HTMLButtonElement>(null);
  const showToc = panel === 'contents';
  const showSettings = panel === 'settings';
  const showBookActions = panel === 'book';
  const { settings, setSettings, positionReady, initialPositionRef, initialLegacyProgressRef, isBookmarked, isBookmarkPending, onPdfPosition, progressLoading, progressError, retryLoadProgress, getSaveState, retryProgress, locked, fileUrl, fileAccessError, textMode, chapterIndex, contentRef, scrollRef, textReady, prevChapter, nextChapter, totalProgress, goToChapter, chapter, epubMode, setEpubMode, epubFixedLayout, epubReady, epubLoading, epubError, setEpubLoadAttempt, epubPosition, epubAtStart, epubAtEnd, epubViewerRef, epubPositionWarning, turnEpubPage, epubContents, epubSection, goToEpubSection, handleBookmark } = useReaderController(doc);

  const isEpub = doc.file_format === 'epub';
  const surfaceTheme = (textMode || doc.file_format === 'epub') && settings.theme === 'sepia' ? 'sepia' : readerTheme;
  const theme = themeMap[readerTheme];
  const surfaceColors = themeMap[surfaceTheme];

  const { change } = useReadingStatuses(false);
  const opened = useRef(false);
  const [openStatusFailed, setOpenStatusFailed] = useState(false);
  const markOpened = useCallback(() => {
    if (opened.current) return;
    opened.current = true;
    setOpenStatusFailed(false);
    void change(doc.id, 'opened').then(() => retryLoadProgress()).catch(() => {
      opened.current = false;
      setOpenStatusFailed(true);
    });
  }, [change, doc.id, retryLoadProgress]);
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
    if (panel === 'book') closeBook.current?.focus({ preventScroll: true });
    if (!panel && previousPanel.current === 'contents') contentsToggle.current?.focus({ preventScroll: true });
    if (!panel && previousPanel.current === 'book') bookToggle.current?.focus({ preventScroll: true });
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

  if (locked || !positionReady) {
    return (
      <div className={`reader-workspace ${theme.bg}`}>
        <ReaderHeader target={headerTarget} theme={readerTheme} title={doc.title} author={doc.author} onBack={onBack} backDestination={backDestination} />
        <div className={`reader-notice ${theme.text}`} role="status">
          {locked ? <DocumentAccessNotice /> : (
            <>
              <p>{progressError ? 'Could not load your reading position.' : 'Restoring your reading position…'}</p>
              {progressError && <button className="mt-4 underline" onClick={() => void retryLoadProgress()}>Retry loading position</button>}
            </>
          )}
        </div>
      </div>
    );
  }

  const saveState = getSaveState(doc.id);
  const pending = !!saveState?.pending;
  const saveMessage = saveState?.storageError && pending
    ? 'Position is not saved on this device. Keep this page open until synced.'
    : saveState?.status === 'conflict' ? saveState.error
    : saveState?.status === 'error' ? 'Could not sync. Position saved on this device; waiting to sync.'
    : saveState?.status === 'saving' ? 'Saving position…'
    : pending ? 'Position saved on this device; waiting to sync.' : saveState?.row ? 'Position saved' : 'Reading position ready';

  const showPageControls = (textMode && !!chapter) || (isEpub && epubMode !== 'continuous');
  const currentPage = textMode ? chapterIndex + 1 : epubPosition.page;
  const pageCount = textMode ? doc.chapters.length : epubPosition.total;
  const showSaveAction = saveState?.status === 'error' || saveState?.status === 'conflict' || (saveState?.storageError && pending);

  const progress = textMode ? totalProgress : isEpub ? epubPosition.progress * 100
    : pdfLocation.total ? pdfLocation.page / pdfLocation.total * 100 : 0;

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
        data-tooltip={readerTheme === 'dark' ? 'Light mode' : 'Dark mode'}
        onClick={() => {
          const nextTheme = readerTheme === 'dark' ? 'light' : 'dark';
          setAppTheme(nextTheme);
          setSettings(previous => ({ ...previous, theme: nextTheme }));
        }}>
        {readerTheme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
      </button>
      <button type="button" className="reader-fit-button" aria-label="Sepia"
        data-tooltip="Sepia" aria-pressed={surfaceTheme === 'sepia'}
        onClick={() => setSettings(previous => ({ ...previous, theme: surfaceTheme === 'sepia' ? readerTheme : 'sepia' }))}>
        <Coffee aria-hidden="true" />
      </button>
    </>
  );

  return (
    <div className={`reader-workspace ${theme.bg}`} data-reader-theme={readerTheme} data-focus-mode={focusMode}>
      <ReaderHeader target={headerTarget} theme={readerTheme} title={doc.title} author={doc.author} onBack={onBack} backDestination={backDestination}>
        {showPageControls && (
          <div className="reader-page-controls" role="group" aria-label="Reading navigation">
            {textMode && (
              <button type="button" className="reader-icon-button" aria-label="Previous chapter"
                disabled={chapterIndex === 0} onClick={prevChapter}>
                <ChevronLeft aria-hidden="true" className="h-4 w-4" />
              </button>
            )}
            <span className="reader-page-number" title={textMode ? 'Chapter' : 'Page in this section'}>
              {isEpub && !epubReady ? '– / –' : `${currentPage} / ${pageCount}`}
            </span>
            {textMode && (
              <button type="button" className="reader-icon-button" aria-label="Next chapter"
                disabled={chapterIndex === pageCount - 1} onClick={nextChapter}>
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
                <button type="button" onClick={() => setPanel('settings')} aria-label="Reader settings" title="Reader settings"
                  aria-expanded={showSettings} className="reader-icon-button">
                  <Settings aria-hidden="true" className="h-4 w-4" />
                </button>
              )}
              <button type="button" onClick={handleBookmark} disabled={isBookmarkPending(doc.id)}
                aria-label={isBookmarked(doc.id) ? 'Remove bookmark' : 'Bookmark document'}
                title={isBookmarked(doc.id) ? 'Remove bookmark' : 'Bookmark document'}
                aria-pressed={isBookmarked(doc.id)} className="reader-icon-button">
                {isBookmarked(doc.id)
                  ? <BookmarkCheck aria-hidden="true" className="h-4 w-4" />
                  : <Bookmark aria-hidden="true" className="h-4 w-4" />}
              </button>
              <button type="button" ref={bookToggle} onClick={() => setPanel(showBookActions ? null : 'book')} aria-controls="reader-book-actions" aria-label="Book actions" title="Book actions"
                aria-expanded={showBookActions} className="reader-icon-button">
                <EllipsisVertical aria-hidden="true" className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </ReaderHeader>

      <div className={`reader-feedback ${showSaveAction || openStatusFailed ? theme.text : 'sr-only'}`}>
        <span role="status">{saveMessage}</span>
        {openStatusFailed && <button className="underline" onClick={markOpened}>Retry recording that this book was opened</button>}
        {(saveState?.status === 'error' || saveState?.status === 'conflict') && (
          <button className="underline" onClick={() => void retryProgress(doc.id)}>
            {saveState.status === 'conflict' ? 'Use this device’s position' : 'Retry saving position'}
          </button>
        )}
      </div>
      <div className="reader-progress" role="progressbar" aria-label="Reading progress"
        aria-valuenow={Math.round(progress)}><div style={{ width: `${progress}%` }} /></div>

      {/* Settings Panel (text mode only) */}
      {(textMode || isEpub) && showSettings && (
        <Modal label="Reader settings"
          className="fixed inset-0 z-50"
          onClose={() => setPanel(null)}
        >
          <div id="reader-settings" className={`reader-settings-panel ${theme.cardBg} border ${theme.border} rounded-xl p-4 sm:p-5`} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4"><h2 className={`font-semibold ${theme.text}`}>Reader settings</h2><button aria-label="Close reader settings" onClick={() => setPanel(null)} className={`reader-icon-button ${theme.hoverBg} ${theme.text}`}><X aria-hidden="true" className="w-4 h-4" /></button></div>
            <div className="space-y-5">
              {/* Font Size */}
              <div>
                <span className={`flex items-center gap-2 text-xs font-medium ${theme.subText} uppercase tracking-wide mb-2`}>
                  <Type aria-hidden="true" className="w-3.5 h-3.5" />
                  Font Size
                </span>
                <div className="flex gap-1.5">
                  {(['small', 'medium', 'large'] as FontSize[]).map((size) => (
                    <button
                      key={size === 'medium' ? 'Medium (default)' : size}
                      onClick={() => setSettings({ ...settings, fontSize: size })}
                      aria-pressed={settings.fontSize === size}
                      className={`min-h-11 flex-1 rounded-lg text-xs font-medium capitalize transition-all ${
                        settings.fontSize === size
                          ? 'bg-amber-700 text-white'
                          : `${theme.text} ${theme.hoverBg}`
                      } ${theme.border} border`}
                    >
                      {size === 'medium' ? 'Medium (default)' : size}
                    </button>
                  ))}
                </div>
              </div>

              <div className="reader-setting-select">
                <label htmlFor="reader-setting-typeface">Typeface</label>
                <select id="reader-setting-typeface" value={settings.typeface}
                  onChange={(event) => setSettings({ ...settings, typeface: event.target.value as Typeface })}>
                  {Object.entries(readerTypefaces).map(([value, { label }]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>

              <div className="reader-setting-select">
                <label htmlFor="reader-setting-width">Reading width</label>
                <select id="reader-setting-width" value={settings.readingWidth}
                  onChange={(event) => setSettings({ ...settings, readingWidth: event.target.value as ReadingWidth })}>
                  <option value="narrow">Narrow</option>
                  <option value="wide">Wide</option>
                  <option value="full">Full width</option>
                </select>
              </div>

              {/* Line Spacing */}
              <div>
                <span className={`text-xs font-medium ${theme.subText} uppercase tracking-wide mb-2`}>
                  Line Spacing
                </span>
                <div className="flex gap-1.5">
                  {(['compact', 'comfortable', 'spacious'] as LineSpacing[]).map((spacing) => (
                    <button
                      key={spacing}
                      onClick={() => setSettings({ ...settings, lineSpacing: spacing })}
                      aria-pressed={settings.lineSpacing === spacing}
                      className={`min-h-11 flex-1 rounded-lg text-xs font-medium capitalize transition-all ${
                        settings.lineSpacing === spacing
                          ? 'bg-amber-700 text-white'
                          : `${theme.text} ${theme.hoverBg}`
                      } ${theme.border} border`}
                    >
                      {spacing}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </Modal>
      )}

      <div className="reader-stage" data-sidebar={showToc ? 'left' : showBookActions ? 'right' : undefined}
        data-pdf={doc.file_format === 'pdf'}>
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
            ) : (
              <p className="py-12 text-center text-sm text-stone-500">
                {fileAccessError || (!doc.file_storage_path && !doc.file_url
                  ? 'The original document file is unavailable. Contact an administrator for help.'
                  : 'Preparing secure document access...')}
              </p>
            )}
          </div>
        )}

        {/* EPUB Reader (epub.js) */}
        {!textMode && doc.file_format === 'epub' && (
          <div className="reader-surface reader-epub-stage" data-reading-surface={surfaceTheme}>
            {epubPositionWarning && <p role="status" className="reader-epub-warning">{epubPositionWarning}</p>}
            {fileUrl && <div ref={epubViewerRef} className="reader-epub-view" data-reading-width={settings.readingWidth} />}
            {fileUrl && (
              <>
                <button type="button" className="reader-fit-button reader-epub-turn reader-epub-turn-previous"
                  aria-label="Previous EPUB page" title="Previous EPUB page" disabled={!epubReady || epubAtStart}
                  onClick={() => void turnEpubPage('previous')}>
                  <ChevronLeft aria-hidden="true" />
                </button>
                <button type="button" className="reader-fit-button reader-epub-turn reader-epub-turn-next"
                  aria-label="Next EPUB page" title="Next EPUB page" disabled={!epubReady || epubAtEnd}
                  onClick={() => void turnEpubPage('next')}>
                  <ChevronRight aria-hidden="true" />
                </button>
              </>
            )}
            <div className="reader-fit-rail reader-epub-rail" role="group" aria-label="EPUB view controls">
              <button type="button" className="reader-fit-button" aria-label="Two-page view" data-tooltip="Two-page view"
                aria-pressed={epubMode === 'spread'} disabled={!epubReady || epubFixedLayout}
                onClick={() => setEpubMode(epubMode === 'spread' ? 'single' : 'spread')}>
                <BookOpen aria-hidden="true" />
              </button>
              <button type="button" className="reader-fit-button" aria-label="Continuous scroll" data-tooltip="Continuous scroll"
                aria-pressed={epubMode === 'continuous'} disabled={!epubReady || epubFixedLayout}
                onClick={() => setEpubMode(epubMode === 'continuous' ? 'single' : 'continuous')}>
                <MoveVertical aria-hidden="true" />
              </button>
              {themeControls}
            </div>
            {!fileUrl && (
              <p className="py-12 text-center text-sm text-stone-500">
                {fileAccessError || (!doc.file_storage_path && !doc.file_url
                  ? 'The original document file is unavailable. Contact an administrator for help.'
                  : 'Preparing secure document access...')}
              </p>
            )}
            {epubLoading && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white">
                <div className="w-8 h-8 border-2 border-amber-600 border-t-transparent rounded-full animate-spin" />
                <p className="text-sm text-stone-500">Loading EPUB...</p>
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
            {chapter && !textReady && <p role="status" className="reader-text-loading">Restoring your reading position…</p>}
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
      </div>
    </div>
  );
}
