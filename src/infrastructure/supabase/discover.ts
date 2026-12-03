import {
  isDiscoverOrigin, type DiscoverBook, type DiscoverBookDetails, type DiscoverCursor,
  type DiscoverFilters, type FeaturedBook,
} from '@/domain/discover';
import { supabase } from './client';
import type { Database } from './database.generated';

type Functions = Database['public']['Functions'];
type BookRow = Functions['list_discover_books']['Returns'][number];
const pageSize = 16;

function toBook(row: Omit<BookRow, 'created_at'>): DiscoverBook[] {
  if (!row.id || !row.title || !row.origin || !isDiscoverOrigin(row.origin)) return [];
  return [{
    id: row.id, title: row.title, author: row.author ?? '', category: row.category ?? '',
    coverUrl: row.cover_url, readingTime: row.reading_time, origin: row.origin, format: row.file_format,
  }];
}

export async function listDiscoverFeatured(signal: AbortSignal): Promise<FeaturedBook[]> {
  const { data, error } = await supabase.rpc('list_discover_featured_picks').abortSignal(signal);
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap(row => toBook(row).map(book => ({ ...book, summary: row.summary ?? '' })));
}

export async function listDiscoverBooks(filters: DiscoverFilters, signal: AbortSignal, before?: DiscoverCursor) {
  const { data, error } = await supabase.rpc('list_discover_books', {
    p_search: filters.search, p_category: filters.category, p_origin: filters.origin, p_format: filters.format,
    ...(before && { p_before_id: before.id, p_before_created_at: before.createdAt }),
  }).abortSignal(signal);
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  const last = rows[pageSize - 1];
  const next = rows.length > pageSize && last?.id && last.created_at ? { id: last.id, createdAt: last.created_at } : null;
  return { books: rows.slice(0, pageSize).flatMap(toBook), next };
}

export async function getDiscoverBook(id: string, signal: AbortSignal): Promise<DiscoverBookDetails | null> {
  const { data, error } = await supabase.rpc('get_discover_book', { p_id: id }).abortSignal(signal);
  if (error) throw new Error(error.message);
  const row = data?.[0];
  const book = row && toBook(row)[0];
  return row && book ? {
    ...book, summary: row.summary ?? '', canSave: row.can_save === true, isSaved: row.is_saved === true,
  } : null;
}
