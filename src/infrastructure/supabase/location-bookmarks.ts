import { createClient } from '@supabase/supabase-js';
import type { BookmarkLocation, LocationBookmarkRepository } from '@/domain/location-bookmarks';
import { publicConfig } from '@/shared/config';
import type { Database } from './database.generated';
import { DOCUMENT_SUMMARY_FIELDS } from './document-fields';
import { mapSummary } from './mappers';
import { supabase } from './client';

type BookmarkRow = Database['public']['Tables']['reading_location_bookmarks']['Row'];

function readLocation(row: BookmarkRow): BookmarkLocation | null {
  if (row.location_version !== 1) return null;
  if (row.format === 'pdf' && row.pdf_page !== null) return { format: 'pdf', page: row.pdf_page };
  if (row.format === 'epub' && row.epub_cfi !== null) {
    const chapter = row.epub_chapter != null && row.epub_chapter_progress != null
      ? { number: row.epub_chapter, progress: row.epub_chapter_progress } : undefined;
    return { format: 'epub', cfi: row.epub_cfi, chapter };
  }
  if (row.format === 'txt' && row.txt_chapter_index !== null && row.txt_chapter_progress !== null) {
    return { format: 'txt', chapterIndex: row.txt_chapter_index, chapterProgress: row.txt_chapter_progress };
  }
  return null;
}

export function createLocationBookmarkRepository(userId: string): LocationBookmarkRepository {
  // Bind mutations to the captured account token even if the app switches accounts mid-request.
  async function mutationClient() {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (session?.user.id !== userId) throw new Error('The account session ended.');
    return createClient<Database>(publicConfig.supabaseUrl, publicConfig.supabaseAnonKey, {
      accessToken: async () => session.access_token,
    });
  }

  return {
    async list(signal) {
      const bookmarks = [];
      const batch = 500;
      for (let offset = 0; ; offset += batch) {
        const { data, error } = await supabase.from('reading_location_bookmarks')
          .select(`*,document:documents(${DOCUMENT_SUMMARY_FIELDS})`)
          .eq('user_id', userId).order('created_at', { ascending: false }).order('id')
          .range(offset, offset + batch - 1).abortSignal(signal);
        if (error) throw error;
        for (const row of data) {
          const location = readLocation(row);
          if (location) bookmarks.push({
            id: row.id, documentId: row.document_id, createdAt: row.created_at,
            location, document: row.document ? mapSummary(row.document) : null,
          });
        }
        if (data.length < batch) return bookmarks;
      }
    },
    async save(documentId, location) {
      const client = await mutationClient();
      const coordinates = location.format === 'pdf' ? { pdf_page: location.page }
        : location.format === 'epub' ? {
          epub_cfi: location.cfi,
          epub_chapter: location.chapter?.number,
          epub_chapter_progress: location.chapter?.progress,
        }
        : { txt_chapter_index: location.chapterIndex, txt_chapter_progress: location.chapterProgress };
      const { error } = await client.from('reading_location_bookmarks')
        .insert({ document_id: documentId, format: location.format, ...coordinates });
      if (error?.code === '23505') return 'existing';
      if (error) throw error;
      return 'saved';
    },
    async remove(id) {
      const client = await mutationClient();
      const { error } = await client.from('reading_location_bookmarks').delete().eq('user_id', userId).eq('id', id);
      if (error) throw error;
    },
  };
}
