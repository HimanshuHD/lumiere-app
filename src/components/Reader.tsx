import './reader-workspace.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useReadingStatuses } from '@/hooks/useData';
import { ReadingStatusControl } from '@/components/ReadingStatusControl';
import { Modal } from '@/shared/ui';
import { LibraryMembershipButton } from '@/components/LibraryMembershipButton';
import { DemoBadge } from '@/components/DemoBadge';
import { ArrowLeft, ChevronLeft, ChevronRight, Bookmark, BookmarkCheck, Settings, List, X, Type, Moon, Sun, ScrollText, Maximize, Minimize } from 'lucide-react';
import type { Document } from '@/domain/documents';
import { type FontSize, type ReadingTheme, type LineSpacing, fontSizeMap, lineHeightMap } from '@/features/reader/preferences';
import { PdfViewer } from '@/components/PdfViewer';
import { useAuth } from '@/features/auth';
import { DocumentAccessNotice } from '@/components/DocumentAccessNotice';
import { useReaderController } from '@/features/reader/session';
interface ReaderProps { document: Document; onBack: () => void; backDestination?: string }
export function Reader(props: ReaderProps) {
  const { user } = useAuth();
  return <ReaderSession key={`${user?.id || 'anonymous'}:${props.document.id}`} {...props} />;
}
function ReaderSession({ document: doc, onBack, backDestination = 'library' }: ReaderProps) {
  const [focusMode, setFocusMode] = useState(false);
  const [panel, setPanel] = useState<'contents' | 'settings' | null>(null);
  const focusToggle = useRef<HTMLButtonElement>(null);
  const showToc = panel === 'contents';
  const showSettings = panel === 'settings';
  const { settings, setSettings, positionReady, initialPositionRef, initialLegacyProgressRef, isBookmarked, isBookmarkPending, onPdfPosition, progressLoading, progressError, retryLoadProgress, getSaveState, retryProgress, locked, fileUrl, fileAccessError, theme, textMode, chapterIndex, contentRef, toolbarRef, textReady, prevChapter, nextChapter, totalProgress, goToChapter, chapter, epubReady, epubLoading, epubError, setEpubLoadAttempt, epubPosition, epubAtStart, epubAtEnd, epubViewerRef, epubPositionWarning, turnEpubPage, handleBookmark } = useReaderController(doc, focusMode);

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
    if (!focusMode || panel) return;
    function exitOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || window.document.querySelector('dialog[open]')) return;
      setFocusMode(false);
      focusToggle.current?.focus({ preventScroll: true });
    }
    window.addEventListener('keydown', exitOnEscape);
    return () => window.removeEventListener('keydown', exitOnEscape);
  }, [focusMode, panel]);

  if (locked) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-3xl flex-col justify-center px-4 py-12">
        <button
          onClick={onBack}
          className="mb-8 inline-flex w-fit items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-stone-600 hover:bg-stone-100"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Back to {backDestination}
        </button>
        <DocumentAccessNotice />
      </div>
    );
  }

  if (!positionReady) {
    return <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3" role="status">
      <p>{progressError ? 'Could not load your reading position.' : 'Restoring your reading position…'}</p>
      {progressError && <button className="text-amber-700 underline" onClick={() => void retryLoadProgress()}>Retry loading position</button>}
      <button className="text-sm underline" onClick={onBack}>Back to {backDestination}</button>
    </div>;
  }

  const saveState = getSaveState(doc.id);
  const pending = !!saveState?.pending;
  const saveMessage = saveState?.storageError && pending
    ? 'Position is not saved on this device. Keep this page open until synced.'
    : saveState?.status === 'conflict' ? saveState.error
    : saveState?.status === 'error' ? 'Could not sync. Position saved on this device; waiting to sync.'
    : saveState?.status === 'saving' ? 'Saving position…'
    : pending ? 'Position saved on this device; waiting to sync.' : saveState?.row ? 'Position saved' : 'Reading position ready';

  return (
    <div className={`reader-workspace ${theme.bg} transition-colors duration-300`} data-focus-mode={focusMode}>
      <div ref={toolbarRef} className={`reader-toolbar ${theme.headerBg} backdrop-blur-md border-b ${theme.border} transition-colors duration-300`}>
        <div className="reader-toolbar-layout" role="group" aria-label="Reader controls">
          <div className="reader-toolbar-group reader-navigation">
            <button
              onClick={onBack}
              aria-label={`Back to ${backDestination}`} title={`Back to ${backDestination}`}
              className={`reader-icon-button ${theme.hoverBg} ${theme.text}`}
            >
              <ArrowLeft aria-hidden="true" className="w-4 h-4" />
            </button>
            {textMode && (
              <button
                onClick={() => setPanel('contents')}
                aria-label="Open contents" title="Contents" aria-expanded={showToc} aria-controls={showToc ? "reader-contents" : undefined}
                className={`reader-icon-button ${theme.hoverBg} ${theme.text}`}
              >
                <List aria-hidden="true" className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className={`reader-title flex items-center gap-2 text-sm font-medium ${theme.subText}`}>
            <span className="truncate" title={doc.title}>{doc.title}</span>
            <DemoBadge document={doc} />
          </div>

          <div className="reader-toolbar-group reader-view-actions">
            {textMode && (
              <button
                onClick={() => setPanel('settings')}
                aria-label="Reader settings" title="Reader settings" aria-expanded={showSettings} aria-controls={showSettings ? "reader-settings" : undefined}
                className={`reader-icon-button ${theme.hoverBg} ${theme.text}`}
              >
                <Settings aria-hidden="true" className="w-4 h-4" />
              </button>
            )}
            <button
              ref={focusToggle}
              onClick={() => setFocusMode(active => !active)}
              aria-label={focusMode ? 'Exit focus mode' : 'Enter focus mode'}
              title={focusMode ? 'Exit focus mode' : 'Enter focus mode'}
              className={`reader-icon-button ${theme.hoverBg} ${theme.text}`}
            >
              {focusMode ? <Minimize aria-hidden="true" className="w-4 h-4" /> : <Maximize aria-hidden="true" className="w-4 h-4" />}
            </button>
          </div>

          <div className="reader-toolbar-group reader-book-actions" hidden={focusMode}>
            <ReadingStatusControl book={doc} />
            <LibraryMembershipButton document={doc} className={`reader-membership ${theme.hoverBg} ${theme.text}`} />
            <button
              onClick={handleBookmark}
              disabled={isBookmarkPending(doc.id)}
              aria-label={isBookmarked(doc.id) ? "Remove bookmark" : "Bookmark document"}
              title={isBookmarked(doc.id) ? "Remove bookmark" : "Bookmark document"}
              aria-pressed={isBookmarked(doc.id)}
              className={`reader-icon-button ${theme.hoverBg} ${theme.text}`}
            >
              {isBookmarked(doc.id) ? (
                <BookmarkCheck aria-hidden="true" className="w-4 h-4 text-amber-600" />
              ) : (
                <Bookmark aria-hidden="true" className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
        <div className={`flex flex-wrap justify-center items-center gap-2 px-3 pb-1 text-xs ${theme.subText}`}>
          <span role="status" aria-live="polite">{saveMessage}</span>
          {openStatusFailed && <button className="underline" onClick={markOpened}>Retry recording that this book was opened</button>}
          {(saveState?.status === 'error' || saveState?.status === 'conflict') && (
            <button className="text-amber-700 underline" onClick={() => void retryProgress(doc.id)}>
              {saveState.status === 'conflict' ? 'Use this device’s position' : 'Retry saving position'}
            </button>
          )}
        </div>
        {/* Progress Bar */}
        <div className={`h-0.5 ${theme.border} border-t`}>
          <div
            className="h-full bg-amber-700 transition-all duration-150"
            style={{ width: textMode ? `${totalProgress}%` : '100%' }}
          />
        </div>
      </div>

      {/* Settings Panel (text mode only) */}
      {textMode && showSettings && (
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
                      key={size}
                      onClick={() => setSettings({ ...settings, fontSize: size })}
                      aria-pressed={settings.fontSize === size}
                      className={`min-h-11 flex-1 rounded-lg text-xs font-medium capitalize transition-all ${
                        settings.fontSize === size
                          ? 'bg-amber-700 text-white'
                          : `${theme.text} ${theme.hoverBg}`
                      } ${theme.border} border`}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </div>

              {/* Theme */}
              <div>
                <span className={`flex items-center gap-2 text-xs font-medium ${theme.subText} uppercase tracking-wide mb-2`}>
                  Theme
                </span>
                <div className="flex gap-1.5">
                  {([
                    { key: 'light' as ReadingTheme, icon: Sun, label: 'Light' },
                    { key: 'sepia' as ReadingTheme, icon: ScrollText, label: 'Sepia' },
                    { key: 'dark' as ReadingTheme, icon: Moon, label: 'Dark' },
                  ]).map(({ key, icon: Icon, label }) => (
                    <button
                      key={key}
                      onClick={() => setSettings({ ...settings, theme: key })}
                      aria-pressed={settings.theme === key}
                      className={`min-h-11 flex-1 rounded-lg text-xs font-medium transition-all flex items-center justify-center gap-1.5 ${
                        settings.theme === key
                          ? 'bg-amber-700 text-white'
                          : `${theme.text} ${theme.hoverBg}`
                      } ${theme.border} border`}
                    >
                      <Icon aria-hidden="true" className="w-3.5 h-3.5" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Line Spacing */}
              <div>
                <span className={`text-xs font-medium ${theme.subText} uppercase tracking-wide mb-2`}>
                  Line Spacing
                </span>
                <div className="flex gap-1.5">
                  {(['comfortable', 'compact'] as LineSpacing[]).map((spacing) => (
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

      {/* TOC Drawer (text mode only) */}
      {textMode && showToc && (
        <Modal label="Contents" className="fixed inset-0 z-50" onClose={() => setPanel(null)}>
          <div
            id="reader-contents"
            className={`reader-contents-panel ${theme.sidebarBg} border-r ${theme.border}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`p-4 border-b ${theme.border} flex items-center justify-between`}>
              <h3 className={`font-serif font-bold ${theme.text} text-lg`}>Contents</h3>
              <button aria-label="Close contents" onClick={() => setPanel(null)} className={`p-1.5 rounded-lg ${theme.hoverBg} ${theme.text}`}>
                <X aria-hidden="true" className="w-4 h-4" />
              </button>
            </div>
            <div className="p-2">
              {/* Document info at top */}
              <div className={`px-3 py-3 mb-2 border-b ${theme.border} pb-3`}>
                <p className={`font-serif font-bold ${theme.text} text-sm`}>{doc.title}</p>
                <DemoBadge document={doc} />
                <p className={`text-xs ${theme.subText} mt-0.5`}>{doc.author}</p>
              </div>
              {doc.chapters.map((ch, idx) => (
                <button
                  key={idx}
                  onClick={() => { goToChapter(idx); setPanel(null); }}
                  aria-current={idx === chapterIndex ? "location" : undefined}
                  className={`min-h-11 w-full text-left px-3 py-2.5 rounded-lg text-sm transition-all flex items-center gap-3 ${
                    idx === chapterIndex
                      ? (settings.theme === 'dark' ? 'bg-amber-400/10 text-amber-300 font-medium' : 'bg-amber-700/10 text-amber-900 font-medium')
                      : `${theme.text} ${theme.hoverBg}`
                  }`}
                >
                  <span className={`text-xs ${theme.subText} font-mono w-5`}>
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="flex-1 line-clamp-2 leading-snug">{ch.title}</span>
                </button>
              ))}
            </div>
          </div>
        </Modal>
      )}

      {/* PDF Reader (pdfjs-dist canvas) */}
      {!textMode && doc.file_format === 'pdf' && !progressLoading && (
        <div className="max-w-5xl mx-auto px-4 sm:px-6">
          {fileUrl ? (
            <PdfViewer
              key={doc.id}
              url={fileUrl}
              title={doc.title}
              initialProgress={initialLegacyProgressRef.current}
              initialPosition={initialPositionRef.current}
              onPositionChange={onPdfPosition}
              onOpened={markOpened}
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

      {epubPositionWarning && <p role="status" className="bg-amber-50 p-2 text-center text-sm text-amber-900">{epubPositionWarning}</p>}
      {/* EPUB Reader (epub.js) */}
      {!textMode && doc.file_format === 'epub' && (
        <div className="reader-epub-stage relative">
          {fileUrl && <div ref={epubViewerRef} className="w-full h-full" />}
          {!fileUrl && (
            <p className="py-12 text-center text-sm text-stone-500">
              {fileAccessError || (!doc.file_storage_path && !doc.file_url
                ? 'The original document file is unavailable. Contact an administrator for help.'
                : 'Preparing secure document access...')}
            </p>
          )}
          {fileUrl && !epubLoading && !epubError && (
            <>
              <button
                onClick={() => void turnEpubPage('previous')}
                disabled={epubAtStart}
                aria-label="Previous EPUB page"
                className="absolute left-2 top-1/2 z-10 -translate-y-1/2 reader-icon-button !rounded-full border border-stone-200 bg-white/90 text-stone-700 shadow-md transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-40 sm:left-6"
              >
                <ChevronLeft aria-hidden="true" className="h-5 w-5" />
              </button>
              <button
                onClick={() => void turnEpubPage('next')}
                disabled={epubAtEnd}
                aria-label="Next EPUB page"
                className="absolute right-2 top-1/2 z-10 -translate-y-1/2 reader-icon-button !rounded-full border border-stone-200 bg-white/90 text-stone-700 shadow-md transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-40 sm:right-6"
              >
                <ChevronRight aria-hidden="true" className="h-5 w-5" />
              </button>
              <div className="absolute bottom-3 left-1/2 z-10 w-max max-w-[calc(100%-1rem)] -translate-x-1/2 rounded-full bg-white/90 px-3 py-1 text-center text-xs text-stone-600 shadow">
                Page {epubPosition.page} of {epubPosition.total} in this section · Overall progress is approximate
              </div>
            </>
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

      {textMode && chapter && !textReady && <p role="status" className="fixed inset-x-0 top-1/2 text-center">Restoring your reading position…</p>}
      {/* Text Content (TXT files) */}
      {textMode && !chapter && <p className="p-12 text-center" role="status">This document has no readable chapters.</p>}
      {textMode && chapter && (
        <div ref={contentRef} style={{ visibility: textReady ? 'visible' : 'hidden' }} className={`reader-text-content pt-8 pb-24 ${theme.bg} transition-colors duration-300`}>
          <div className="max-w-2xl mx-auto px-6 sm:px-8">
            {/* Title section (only on first chapter) */}
            {chapterIndex === 0 && (
              <div className="mb-12 text-center pt-4">
                <p className={`text-xs uppercase tracking-widest ${theme.accent} font-medium mb-3`}>
                  {doc.category}
                </p>
                <h1 className={`font-serif font-bold ${theme.text} text-3xl sm:text-4xl tracking-tight mb-3`}>
                  {doc.title}
                </h1>
                <DemoBadge document={doc} />
                <p className={`${theme.subText} text-sm`}>by {doc.author}</p>
                <div className={`w-12 h-px ${theme.border} border-t mx-auto mt-6`} />
              </div>
            )}

            {/* Chapter header */}
            <div className="mb-8">
              <p className={`text-xs uppercase tracking-widest ${theme.subText} font-medium mb-2`}>
                Chapter {chapterIndex + 1} of {doc.chapters.length}
              </p>
              <h2 className={`font-serif font-bold ${theme.text} text-2xl sm:text-3xl tracking-tight`}>
                {chapter.title}
              </h2>
            </div>

            {/* Chapter content */}
            <div
              className={`${theme.text} ${fontSizeMap[settings.fontSize]} ${lineHeightMap[settings.lineSpacing]} transition-all duration-300`}
            >
              {chapter.content.split('\n\n').map((paragraph, i) => (
                <p key={i} className="mb-6 whitespace-pre-line">
                  {paragraph}
                </p>
              ))}
            </div>

            {/* Chapter Navigation */}
            <div className={`mt-16 pt-8 border-t ${theme.border} flex items-center justify-between`}>
              <button
                onClick={prevChapter}
                disabled={chapterIndex === 0}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-all ${
                  chapterIndex === 0
                    ? `opacity-40 cursor-not-allowed ${theme.text}`
                    : `${theme.text} ${theme.hoverBg} border ${theme.border}`
                }`}
              >
                <ChevronLeft aria-hidden="true" className="w-4 h-4" />
                Previous
              </button>
              <span className={`text-xs ${theme.subText}`}>
                {chapterIndex + 1} / {doc.chapters.length}
              </span>
              <button
                onClick={nextChapter}
                disabled={chapterIndex === doc.chapters.length - 1}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-all ${
                  chapterIndex === doc.chapters.length - 1
                    ? `opacity-40 cursor-not-allowed ${theme.text}`
                    : `${theme.text} ${theme.hoverBg} border ${theme.border}`
                }`}
              >
                Next
                <ChevronRight aria-hidden="true" className="w-4 h-4" />
              </button>
            </div>

            {/* End of book */}
            {chapterIndex === doc.chapters.length - 1 && (
              <div className="mt-12 text-center">
                <div className={`w-12 h-px ${theme.border} border-t mx-auto mb-4`} />
                <p className={`text-sm ${theme.subText} italic`}>The End</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
