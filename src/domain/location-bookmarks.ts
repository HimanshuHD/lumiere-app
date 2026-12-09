import type { DocumentSummary } from './document-summary.ts';
import type { ReaderPosition } from './reading-position.ts';

export type BookmarkLocation =
  | { format: 'pdf'; page: number }
  | { format: 'epub'; cfi: string; chapter?: { number: number; progress: number } }
  | { format: 'txt'; chapterIndex: number; chapterProgress: number };

export interface LocationBookmark {
  id: string;
  documentId: string;
  createdAt: string;
  location: BookmarkLocation;
  document: DocumentSummary | null;
}

export function bookmarkLocation(position: ReaderPosition): BookmarkLocation {
  if (position.format === 'pdf') return { format: 'pdf', page: position.page };
  if (position.format === 'epub') return { format: 'epub', cfi: position.cfi };
  return {
    format: 'txt',
    chapterIndex: position.chapterIndex,
    chapterProgress: Math.round(position.chapterProgress * 10000) / 10000,
  };
}

export function locationKey(location: BookmarkLocation) {
  if (location.format === 'pdf') return `pdf:${location.page}`;
  if (location.format === 'epub') return `epub:${location.cfi}`;
  return `txt:${location.chapterIndex}:${location.chapterProgress}`;
}

export function locationLabel(location: BookmarkLocation) {
  if (location.format === 'pdf') return `Page ${location.page}`;
  if (location.format === 'txt') return `Chapter ${location.chapterIndex + 1} · ${Math.round(location.chapterProgress * 100)}%`;
  if (location.chapter) return `Chapter ${location.chapter.number} · ${Math.round(location.chapter.progress * 100)}%`;
  const step = Number(/^epubcfi\(\/\d+(?:\[[^\]]*\])?\/(\d+)/.exec(location.cfi)?.[1]);
  return Number.isSafeInteger(step) && step > 0 ? `EPUB section ${Math.ceil(step / 2)}` : 'EPUB location';
}

export interface LocationBookmarkRepository {
  list(signal: AbortSignal): Promise<LocationBookmark[]>;
  save(documentId: string, location: BookmarkLocation): Promise<'saved' | 'existing'>;
  remove(id: string): Promise<void>;
}
