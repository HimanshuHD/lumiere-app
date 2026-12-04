import { DOCUMENT_FORMATS, type DocumentFormat } from './documents.ts';

export const DISCOVER_ORIGINS = {
  demo: 'Demo story',
  user_upload: 'Shared upload',
  catalog_import: 'Catalog import',
} as const;

export type DiscoverOrigin = keyof typeof DISCOVER_ORIGINS;
export type DiscoverFilters = {
  search: string;
  category: string;
  origin: DiscoverOrigin | '';
  format: DocumentFormat | '';
};

export const emptyDiscoverFilters: DiscoverFilters = { search: '', category: '', origin: '', format: '' };

export function isDiscoverOrigin(value: string): value is DiscoverOrigin {
  return Object.prototype.hasOwnProperty.call(DISCOVER_ORIGINS, value);
}

export function parseDiscoverFilters(search: string): DiscoverFilters {
  const params = new URLSearchParams(search);
  const searchText = Array.from(params.get('q') ?? '', character =>
    character < ' ' || character.charCodeAt(0) === 127 ? ' ' : character,
  ).join('').trim();
  const category = params.get('category') ?? '';
  const origin = params.get('origin') ?? '';
  const format = params.get('format') ?? '';
  return {
    search: Array.from(searchText).slice(0, 100).join(''),
    category: /^[a-z0-9][a-z0-9-]{0,79}$/.test(category) ? category : '',
    origin: isDiscoverOrigin(origin) ? origin : '',
    format: DOCUMENT_FORMATS.find(value => value === format) ?? '',
  };
}

export function discoverQuery(filters?: DiscoverFilters): string {
  if (!filters) return '';
  const params = new URLSearchParams();
  if (filters.search) params.set('q', filters.search);
  if (filters.category) params.set('category', filters.category);
  if (filters.origin) params.set('origin', filters.origin);
  if (filters.format) params.set('format', filters.format);
  return params.size ? '?' + params.toString() : '';
}

export type DiscoverSaveState = { canSave: boolean; isSaved: boolean };

export type DiscoverBook = DiscoverSaveState & {
  id: string;
  title: string;
  author: string;
  category: string;
  coverUrl: string | null;
  readingTime: number | null;
  origin: DiscoverOrigin;
  format: string | null;
};
export type FeaturedBook = DiscoverBook & { summary: string };
export type DiscoverBookDetails = FeaturedBook;
export type DiscoverHomeRail = { key: string; title: string; books: DiscoverBook[] };
export type DiscoverCursor = { createdAt: string; id: string };
