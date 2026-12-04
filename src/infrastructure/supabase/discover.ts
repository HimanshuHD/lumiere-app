import {
  isDiscoverOrigin, type DiscoverBook, type DiscoverBookDetails, type DiscoverCursor,
  type DiscoverFilters, type DiscoverHomeRail, type DiscoverSaveState, type FeaturedBook,
} from '@/domain/discover';
import { supabase } from './client';
import type { Database } from './database.generated';

type Functions = Database['public']['Functions'];
type BookRow = Functions['list_discover_books']['Returns'][number];
const pageSize = 16;

const unsaveable: DiscoverSaveState = { canSave: false, isSaved: false };

type DiscoverBookRow = Omit<BookRow, 'created_at'>;

function toBook(row: DiscoverBookRow, states?: ReadonlyMap<string, DiscoverSaveState>): DiscoverBook[] {
  if (!row.id || !row.title || !row.origin || !isDiscoverOrigin(row.origin)) return [];
  return [{
    ...(states?.get(row.id) ?? unsaveable),
    id: row.id, title: row.title, author: row.author ?? '', category: row.category ?? '',
    coverUrl: row.cover_url, readingTime: row.reading_time, origin: row.origin, format: row.file_format,
  }];
}

async function readSaveStates(ids: string[], signal?: AbortSignal) {
  const states = new Map<string, DiscoverSaveState>();
  if (!ids.length) return states;
  const request = supabase.rpc('get_discover_save_states', { p_ids: ids });
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (error) throw new Error(error.message);
  for (const row of data ?? []) {
    if (row.id) states.set(row.id, { canSave: row.can_save === true, isSaved: row.is_saved === true });
  }
  return states;
}

function uniqueBookIds(rows: DiscoverBookRow[]) {
  return Array.from(new Set(rows.flatMap(row => row.id ? [row.id] : [])));
}

export async function canSaveDiscoverBook(id: string) {
  return (await readSaveStates([id])).get(id)?.canSave === true;
}

export async function listDiscoverFeatured(signal: AbortSignal): Promise<FeaturedBook[]> {
  const { data, error } = await supabase.rpc('list_discover_featured_picks').abortSignal(signal);
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  const states = await readSaveStates(uniqueBookIds(rows), signal);
  return rows.flatMap(row => toBook(row, states).map(book => ({ ...book, summary: row.summary ?? '' })));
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
  const page = rows.slice(0, pageSize);
  const states = await readSaveStates(uniqueBookIds(page), signal);
  return { books: page.flatMap(row => toBook(row, states)), next };
}

export async function listDiscoverHomeRails(signal: AbortSignal): Promise<DiscoverHomeRail[]> {
  const { data, error } = await supabase.rpc('list_discover_home_rails').abortSignal(signal);
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  const states = await readSaveStates(uniqueBookIds(rows), signal);
  const rails = new Map<string, DiscoverHomeRail>();
  for (const row of rows) {
    const [book] = toBook(row, states);
    if (!row.rail_key || !row.rail_title || !book) continue;
    const rail = rails.get(row.rail_key) ?? { key: row.rail_key, title: row.rail_title, books: [] };
    rail.books.push(book);
    rails.set(rail.key, rail);
  }
  return Array.from(rails.values());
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

export async function startDiscoverRead(id: string, signal: AbortSignal) {
  const { error } = await supabase.rpc('start_discover_read', { p_id: id }).abortSignal(signal);
  if (error) throw error;
}

export async function getDiscoverCover(id: string): Promise<Blob | null> {
  const { data } = await supabase.functions.invoke('discover-cover', { body: { id } });
  return data instanceof Blob && data.size ? data : null;
}

export async function getDiscoverChapterCounts(ids: string[], signal: AbortSignal) {
  const counts = new Map<string, number>();
  for (let start = 0; start < ids.length; start += 40) {
    const { data, error } = await supabase.from('documents').select('id,chapter_count')
      .in('id', ids.slice(start, start + 40)).abortSignal(signal);
    if (error) throw error;
    for (const row of data) if (row.chapter_count) counts.set(row.id, row.chapter_count);
  }
  return counts;
}
